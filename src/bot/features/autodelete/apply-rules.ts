// Applying the autodelete and autopublish rules to new messages. It runs in a background
// message hook (index.ts autodelete()), beside the other hooks and the command, so a slow
// or failing rule never holds up commands; the running bot hands it its timed events and
// REST calls.

import { hasPermissions } from "../../../lib/permissions";
import type { MessagePayload, GuildLookup } from "../../framework";
import * as d from "discord-api-types/v10";
import { PermissionFlagsBits as P } from "discord-api-types/v10";
import { type AutodeleteRule, type DeleteRule, loadRules } from "./storage";
import type { PauseTracker } from "./pause";
import type { TimedEvents } from "../../../jobs/timed-events";
import { reportError } from "../../../observability/report-error";
import { discordErrorCode } from "../../../lib/discord-errors";
import type { UsageCounts } from "../../../observability/command-usage";
import type { ChannelId, GuildId, RoleId } from "../../../lib/snowflake";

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
function isChat(msg: MessagePayload): boolean {
	return (
		!msg.author.bot &&
		msg.attachments.length === 0 &&
		(msg.components ?? []).length === 0 &&
		msg.embeds.length === 0 &&
		!(msg.content.includes("http://") || msg.content.includes("https://"))
	);
}

/** Where a message is: its channel, the thread's channel, and their category. */
function placesOf(msg: MessagePayload, guilds: GuildLookup): ChannelId[] {
	const channelId = msg.channel_id;
	const c = guilds.channel(channelId);
	const parent = c?.parentId ? guilds.channel(c.parentId) : undefined;
	return [channelId, c?.parentId, c?.categoryId, parent?.categoryId].filter(
		(id) => id !== undefined,
	);
}

/** Whether a delete rule covers a message: where, whose, which. */
function deletes(
	rule: DeleteRule,
	msg: MessagePayload,
	guilds: GuildLookup,
): boolean {
	if (rule.channels.length) {
		const places = rule.exactChannels
			? [msg.channel_id]
			: placesOf(msg, guilds);
		if (!places.some((id) => rule.channels.includes(id))) return false;
	}
	// undefined for webhook messages: they have no roles
	const roles = msg.member?.roles ?? [];
	const hasRole = (ids: RoleId[]) => ids.some((r) => roles.includes(r));
	if (
		(rule.users.length || rule.roles.length) &&
		!rule.users.includes(msg.author.id) &&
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
	msg: MessagePayload,
	deps: AutodeleteDeps,
): Promise<void> {
	const guildId = msg.guild_id;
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

/**
 * Why the bot can't publish messages in `channelId` now, from our own guild state: the
 * channel is gone, isn't an announcement channel (any more), or the bot lacks the
 * permission (Manage Messages for others' messages, Send Messages for its own). Unknown
 * permissions count as allowed.
 */
export function publishProblem(
	guilds: GuildLookup,
	channelId: ChannelId,
	own = false,
): "gone" | "type" | "permission" | undefined {
	const c = guilds.channel(channelId);
	if (!c) return "gone";
	if (c.type !== d.ChannelType.GuildAnnouncement) return "type";
	const needs = P.ViewChannel | (own ? P.SendMessages : P.ManageMessages);
	return hasPermissions(guilds.botPermissionsFor(channelId), needs) === false
		? "permission"
		: undefined;
}

/**
 * Discord's answers to a crosspost that a rule expects: the message was published already,
 * or the server took the channel or the permission away (the rule's card says so).
 */
const PUBLISH_REFUSALS: ReadonlySet<number> = new Set([
	d.RESTJSONErrorCodes.ThisMessageWasAlreadyCrossposted,
	d.RESTJSONErrorCodes.UnknownChannel,
	d.RESTJSONErrorCodes.MissingAccess,
	d.RESTJSONErrorCodes.MissingPermissions,
	d.RESTJSONErrorCodes.CannotExecuteActionOnThisChannelType,
]);

/**
 * A publish rule: crossposts a new message in its announcement channel, unless the bot
 * can't there now (checked first, so no call Discord would refuse).
 */
async function publish(
	rule: Extract<AutodeleteRule, { type: "publish" }>,
	msg: MessagePayload,
	guildId: GuildId,
	deps: AutodeleteDeps,
): Promise<void> {
	if (msg.channel_id !== rule.channel || !PUBLISHED_TYPES.includes(msg.type))
		return;
	deps.usage.event("autodelete", "publish", guildId);
	const own = msg.author.id === deps.guilds.botUserId;
	const problem = publishProblem(deps.guilds, msg.channel_id, own);
	// "gone": the guild state doesn't know the channel the message came from; tried
	if (problem === "type" || problem === "permission") return;
	try {
		await deps.crosspost(msg.channel_id, msg.id);
	} catch (e) {
		const code = discordErrorCode(e);
		if (code === undefined || !PUBLISH_REFUSALS.has(code)) throw e;
	}
}

/** A delete rule: queues the message's delete if the rule covers it. */
async function deleteLater(
	rule: DeleteRule,
	msg: MessagePayload,
	guildId: GuildId,
	deps: AutodeleteDeps,
): Promise<void> {
	const channelId = msg.channel_id;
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
		// kept: {{DoNotDelete}} from someone with Manage Messages in the channel, or a webhook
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
 * Whether the message's author may keep it with {{DoNotDelete}}: they have Manage Messages
 * in its channel (unknown permissions count as yes). A webhook's message has no member: it
 * counts as yes, so the integrations and announcements a server posts through its webhooks
 * can keep theirs.
 */
function managesMessages(
	msg: MessagePayload,
	guildId: GuildId,
	guilds: GuildLookup,
): boolean {
	const roles = msg.member?.roles;
	if (!roles) return true;
	const perms = guilds.permissionsFor(
		guildId,
		msg.channel_id,
		msg.author.id,
		roles,
	);
	return hasPermissions(perms, P.ManageMessages) !== false;
}

/** A queued delete's key, before the message's id: a pin cancels it by this. */
const AUTODELETE_KEY = "AUTODELETE:";

/** A message that is pinned is kept: the pin's system message cancels its autodelete. */
export function cancelAutodeleteOnPin(
	msg: MessagePayload,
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
