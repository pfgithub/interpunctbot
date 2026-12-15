// Applying the autodelete and autopublish rules to new messages. It runs in a background
// message hook (index.ts applyingRules), beside the other hooks and the command, so a slow
// or failing rule never holds up commands; the running bot hands it its timed events and
// REST calls.

import { hasPermissions } from "../../../lib/permissions";
import * as d from "discord-api-types/v10";
import { PermissionFlagsBits as P } from "discord-api-types/v10";
import { type AutodeleteRule, type DeleteRule, loadRules } from "./storage";
import type { PauseTracker } from "./pause";
import type { TimedEvents } from "../../../jobs/timed-events";
import { reportError } from "../../../observability/report-error";
import { discordErrorCode } from "../../../lib/discord-errors";
import type { UsageCounts } from "../../../observability/command-usage";
import type { GuildLookup } from "../../framework";
import type {
	ChannelId,
	GuildId,
	RoleId,
	UserId,
} from "../../../lib/snowflake";

/** What applying the rules needs from the running bot. */
type AutodeleteDeps = {
	guilds: GuildLookup;
	timedEvents: Pick<TimedEvents, "queue" | "cancelDeletesInChannel">;
	/** which rules are paused where the bot can't delete (pause.ts) */
	pauses: PauseTracker;
	/** POST /channels/:channel/messages/:message/crosspost */
	crosspost(channelId: string, messageId: string): Promise<void>;
	usage: Pick<UsageCounts, "event">;
};

/**
 * Whether the bot may delete others' messages in `channelId` now, from our own guild state
 * (src/transport/guilds.ts: roles, overwrites, the bot's roles); unknown means yes.
 */
export function botCanDeleteIn(
	guilds: GuildLookup,
	channelId: ChannelId,
): boolean {
	return (
		hasPermissions(
			guilds.botPermissionsFor(channelId),
			P.ManageMessages | P.ViewChannel,
		) !== false
	);
}

/** Chat: a person's message without a link, a file, an embed or components. */
function isChat(msg: d.GatewayMessageCreateDispatchData): boolean {
	return (
		!msg.author.bot &&
		msg.attachments.length === 0 &&
		(msg.components ?? []).length === 0 &&
		msg.embeds.length === 0 &&
		!(msg.content.includes("http://") || msg.content.includes("https://"))
	);
}

/** Where a message is: its channel, the thread's channel, and their category. */
function placesOf(
	msg: d.GatewayMessageCreateDispatchData,
	guilds: GuildLookup,
): ChannelId[] {
	const channelId = msg.channel_id as ChannelId;
	const c = guilds.channel(channelId);
	const parent = c?.parentId ? guilds.channel(c.parentId) : undefined;
	return [channelId, c?.parentId, c?.categoryId, parent?.categoryId].filter(
		(id) => id !== undefined,
	);
}

/** Whether a delete rule covers a message: where, whose, which. */
function deletes(
	rule: DeleteRule,
	msg: d.GatewayMessageCreateDispatchData,
	guilds: GuildLookup,
): boolean {
	if (
		rule.channels.length &&
		!placesOf(msg, guilds).some((id) => rule.channels.includes(id))
	)
		return false;
	// undefined for webhook messages: they have no roles
	const roles = (msg.member?.roles ?? []) as RoleId[];
	const hasRole = (ids: RoleId[]) => ids.some((r) => roles.includes(r));
	if (
		(rule.users.length || rule.roles.length) &&
		!rule.users.includes(msg.author.id as UserId) &&
		!hasRole(rule.roles)
	)
		return false;
	if (rule.onlyRoles.length && !hasRole(rule.onlyRoles)) return false;
	if (hasRole(rule.keepRoles)) return false;
	switch (rule.messages.type) {
		case "all":
			return true;
		case "chat":
			return isChat(msg);
		case "prefix":
			return rule.messages.prefixes.some((p) =>
				msg.content.startsWith(p),
			);
	}
}

/**
 * The Message Content usage key of a rule that decides on the message's text. The stored
 * usage key of chat rules is `autodelete_textonly`, chat's earlier name, so the counts go on
 * in the same series.
 */
const CONTENT_USAGE = {
	chat: "autodelete_textonly",
	prefix: "autodelete_prefix",
} as const;

/** The messages a publish rule crossposts: Discord refuses system messages (pins, follows…). */
const PUBLISHED_TYPES: readonly d.MessageType[] = [
	d.MessageType.Default,
	d.MessageType.Reply,
];

/**
 * Applies the autodelete and autopublish rules to a new message (any guild message, the
 * bot's own and webhooks' included): matching reads the payload (channel, author, content,
 * attachments, the member's roles), permissions come from our own guild state. A rule that
 * fails is reported, and the rules after it still run.
 */
export async function applyAutodelete(
	msg: d.GatewayMessageCreateDispatchData,
	deps: AutodeleteDeps,
): Promise<void> {
	// the gateway's message: its ids enter here
	const guildId = msg.guild_id as GuildId | undefined;
	if (!guildId) return;
	const rules = await loadRules(guildId);
	for (const rule of rules) {
		if (rule.type === "inert" || rule.disabled) continue;
		try {
			if (rule.type === "publish")
				await publish(rule, msg, guildId, deps);
			else await deleteLater(rule, msg, guildId, deps);
		} catch (e) {
			reportError(guildId, "MessageCreate", e, {
				channel_id: msg.channel_id,
				message_id: msg.id,
			});
		}
	}
}

/** A publish rule: crossposts a new message in its announcement channel. */
async function publish(
	rule: Extract<AutodeleteRule, { type: "publish" }>,
	msg: d.GatewayMessageCreateDispatchData,
	guildId: GuildId,
	deps: AutodeleteDeps,
): Promise<void> {
	if (msg.channel_id !== rule.channel || !PUBLISHED_TYPES.includes(msg.type))
		return;
	deps.usage.event("autodelete", "publish", guildId);
	try {
		await deps.crosspost(msg.channel_id, msg.id);
	} catch (e) {
		// 40033: someone already published it
		if (
			discordErrorCode(e) !==
			d.RESTJSONErrorCodes.ThisMessageWasAlreadyCrossposted
		)
			throw e;
	}
}

/** A delete rule: queues the message's delete if the rule covers it. */
async function deleteLater(
	rule: DeleteRule,
	msg: d.GatewayMessageCreateDispatchData,
	guildId: GuildId,
	deps: AutodeleteDeps,
): Promise<void> {
	const channelId = msg.channel_id as ChannelId;
	if (!deletes(rule, msg, deps.guilds)) return;
	deps.usage.event("autodelete", rule.messages.type, guildId);
	if (rule.messages.type !== "all")
		deps.usage.event(
			"message_content",
			CONTENT_USAGE[rule.messages.type],
			guildId,
		);
	if (
		msg.content.includes("{{DoNotDelete}}") &&
		managesMessages(msg, guildId, deps.guilds)
	) {
		// kept: {{DoNotDelete}} from someone with Manage Messages in the channel
		deps.usage.event("message_content", "autodelete_donotdelete", guildId);
		return;
	}
	// its own messages need no permission, and say nothing about whether it can delete
	// others' there: they neither pause nor resume the rule
	const allowed =
		msg.author.id === deps.guilds.botUserId ||
		(await deps.pauses.canQueueDelete(
			guildId,
			rule,
			channelId,
			botCanDeleteIn(deps.guilds, channelId),
			deps,
		));
	if (allowed)
		await deps.timedEvents.queue(
			{
				guildId,
				key: AUTODELETE_KEY + msg.id,
				content: {
					kind: "delete_message",
					channel_id: msg.channel_id,
					message_id: msg.id,
				},
			},
			rule.afterMs,
		);
}

/**
 * Whether the message's author has Manage Messages in its channel. A webhook's message has
 * no member and no permissions: proxy bots post any member's text through webhooks.
 */
function managesMessages(
	msg: d.GatewayMessageCreateDispatchData,
	guildId: GuildId,
	guilds: GuildLookup,
): boolean {
	const roles = msg.member?.roles as RoleId[] | undefined;
	if (!roles) return false;
	const perms = guilds.permissionsFor(
		guildId,
		msg.channel_id as ChannelId,
		msg.author.id as UserId,
		roles,
	);
	return hasPermissions(perms, P.ManageMessages) !== false;
}

/** A queued delete's key, before the message's id: a pin cancels it by this. */
const AUTODELETE_KEY = "AUTODELETE:";

/** A message that is pinned is kept: the pin's system message cancels its autodelete. */
export function cancelAutodeleteOnPin(
	msg: d.GatewayMessageCreateDispatchData,
	timedEvents: Pick<TimedEvents, "cancelByKey">,
): void {
	const guildId = msg.guild_id;
	const pinned = msg.message_reference?.message_id;
	if (!guildId || msg.type !== d.MessageType.ChannelPinnedMessage || !pinned)
		return;
	timedEvents.cancelByKey(AUTODELETE_KEY + pinned).catch((e: unknown) => {
		reportError(guildId, "CancelPin", e, {
			channel_id: msg.channel_id,
			message_id: pinned,
		});
	});
}
