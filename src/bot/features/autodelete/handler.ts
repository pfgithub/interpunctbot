// Applying the autodelete and autopublish rules to new messages. It runs on its own
// MESSAGE_CREATE listener (src/bot/run.ts), beside the dispatcher, so a slow or failing rule never
// holds up commands; the running bot hands it its guild state and REST calls.

import * as d from "discord-api-types/v10";
import { PermissionFlagsBits as P } from "discord-api-types/v10";
import { type AutodeleteRule, listRules } from "./storage";
import type { PauseTracker } from "./pause";
import type { TimedEvents } from "../../../jobs/timed-events";
import {
	discordErrorCode,
	reportError,
} from "../../../observability/report-error";
import { countEvent } from "../../../observability/command-usage";
import type { GuildLookup } from "../../framework";

/** What the handler needs from the running bot. */
type AutodeleteDeps = {
	guilds: GuildLookup;
	timedEvents: Pick<TimedEvents, "queue" | "cancelDeletesInChannel">;
	/** which rules are paused where the bot can't delete (pause.ts) */
	pauses: PauseTracker;
	/** POST /channels/:channel/messages/:message/crosspost */
	crosspost(channelId: string, messageId: string): Promise<void>;
};

/**
 * Whether the bot may delete a message by `authorId` in `channelId` now, from our own guild
 * state (src/transport/guilds.ts: roles, overwrites, the bot's roles). Its own messages need
 * no permission; unknown means yes.
 */
function botCanDelete(
	guilds: GuildLookup,
	channelId: string,
	authorId: string,
): boolean {
	if (authorId === guilds.botUserId) return true;
	const perms = guilds.botPermissionsFor(channelId);
	if (perms === undefined) return true;
	const need = P.ManageMessages | P.ViewChannel;
	return (perms & need) === need;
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

/** Whether a match rule (the panel's) covers a message: where, whose, which. */
function matches(
	rule: Extract<AutodeleteRule, { type: "match" }>,
	msg: d.GatewayMessageCreateDispatchData,
	guilds: GuildLookup,
): boolean {
	if (rule.channels.length) {
		// a thread is in its channel, a channel in its category
		const c = guilds.channel(msg.channel_id);
		const parent = c?.parentId ? guilds.channel(c.parentId) : undefined;
		const where = [
			msg.channel_id,
			c?.parentId,
			c?.categoryId,
			parent?.categoryId,
		];
		if (!where.some((id) => id && rule.channels.includes(id))) return false;
	}
	if (rule.users.length || rule.roles.length) {
		const roles = msg.member?.roles ?? [];
		if (
			!rule.users.includes(msg.author.id) &&
			!rule.roles.some((r) => roles.includes(r))
		)
			return false;
	}
	switch (rule.messages.type) {
		case "all":
			return true;
		case "textonly":
			return isChat(msg);
		case "prefix":
			return rule.messages.prefixes.some((p) =>
				msg.content.startsWith(p),
			);
	}
}

/** Whether the rule applies to the message (before {{DoNotDelete}} and the pause). */
function ruleMatches(
	rule: AutodeleteRule,
	msg: d.GatewayMessageCreateDispatchData,
	guilds: AutodeleteDeps["guilds"],
): boolean {
	const memberRoles = msg.member?.roles; // undefined for webhook messages: they have no roles
	let deleteMsg = false;
	if (rule.type === "channel" && msg.channel_id === rule.channel) {
		deleteMsg = true;
	} else if (rule.type === "textonly" && msg.channel_id === rule.channel) {
		deleteMsg = isChat(msg);
	} else if (rule.type === "user" && msg.author.id === rule.user) {
		deleteMsg = true;
	} else if (rule.type === "prefix" && msg.content.startsWith(rule.prefix)) {
		deleteMsg = true;
	} else if (rule.type === "role" && memberRoles?.includes(rule.role)) {
		deleteMsg = true;
	} else if (rule.type === "match") {
		deleteMsg = matches(rule, msg, guilds);
	}
	// a user, role or prefix rule limited to some channels
	if (
		deleteMsg &&
		rule.only_channels?.length &&
		!rule.only_channels.includes(msg.channel_id)
	)
		deleteMsg = false;
	// counting rules (no command creates them) match nothing
	const apply_to_only = rule.apply_roles?.include_only || [];
	const exclude_roles = rule.apply_roles?.exclude || [];

	if (deleteMsg) {
		const has_exclude = exclude_roles.some((v) => memberRoles?.includes(v));
		const has_apto = apply_to_only.some((v) => memberRoles?.includes(v));
		if (!has_apto && apply_to_only.length > 0) deleteMsg = false;
		if (has_exclude) deleteMsg = false;
	}
	return deleteMsg;
}

/** Counts a match, and the rules that decided on the message's text (Message Content intent). */
function countMatch(rule: AutodeleteRule, guildId: string): void {
	countEvent("autodelete", rule.type, guildId);
	// these rule types decide on the message's text (Message Content intent)
	if (rule.type === "prefix")
		countEvent("message_content", "autodelete_prefix", guildId);
	if (rule.type === "textonly")
		countEvent("message_content", "autodelete_textonly", guildId);
	if (rule.type === "match" && rule.messages.type !== "all")
		countEvent(
			"message_content",
			`autodelete_${rule.messages.type}`,
			guildId,
		);
}

/**
 * Autodelete rules (`ip!autodelete`), on the raw MESSAGE_CREATE: the rule matching reads the
 * payload (channel, author, content, attachments, the member's roles), permissions come from
 * our own guild state. Any guild message, the bot's own and webhooks' included.
 */
async function applyAutodelete(
	msg: d.GatewayMessageCreateDispatchData,
	deps: AutodeleteDeps,
): Promise<void> {
	const guildId = msg.guild_id;
	if (!guildId) return;
	const rules = await listRules(guildId);
	if (rules.length === 0) return;
	const memberRoles = msg.member?.roles; // undefined for webhook messages: they have no roles

	for (const rule of rules) {
		if (rule.disabled) continue;
		if (!ruleMatches(rule, msg, deps.guilds)) continue;

		countMatch(rule, guildId);
		if (typeof rule.duration === "number") {
			// {{DoNotDelete}} from someone with Manage Messages in the channel (webhooks: yes)
			const authorPerms = memberRoles
				? deps.guilds.permissionsFor(
						guildId,
						msg.channel_id,
						msg.author.id,
						memberRoles,
					)
				: undefined;
			const authorManagesMessages =
				authorPerms === undefined ||
				(authorPerms & P.ManageMessages) !== 0n;
			if (
				msg.content.includes("{{DoNotDelete}}") &&
				authorManagesMessages
			) {
				// kept: {{DoNotDelete}} bypasses the rule
				countEvent(
					"message_content",
					"autodelete_donotdelete",
					guildId,
				);
			} else if (
				await deps.pauses.autodeleteAllowed(
					guildId,
					rule,
					msg.channel_id,
					botCanDelete(deps.guilds, msg.channel_id, msg.author.id),
					deps,
				)
			) {
				await deps.timedEvents.queue(
					{
						guildId,
						search: "AUTODELETE:" + msg.id,
						content: {
							kind: "delete_message",
							channel_id: msg.channel_id,
							message_id: msg.id,
						},
					},
					rule.duration,
				);
			}
		} else if (rule.duration.type === "autopublish") {
			try {
				await deps.crosspost(msg.channel_id, msg.id);
			} catch (e) {
				// 40033: someone already published it
				if (discordErrorCode(e) !== 40033) throw e;
			}
		}
	}
}

/** A message that is pinned is kept: the pin's system message cancels its autodelete. */
export function cancelAutodeleteOnPin(
	msg: d.GatewayMessageCreateDispatchData,
	timedEvents: Pick<TimedEvents, "cancelSearch">,
): void {
	if (msg.guild_id == null) return;
	const guild_id = msg.guild_id;
	if (msg.type === d.MessageType.ChannelPinnedMessage) {
		if (msg.message_reference != null) {
			timedEvents
				.cancelSearch("AUTODELETE:" + msg.message_reference.message_id)
				.catch((e: unknown) => {
					reportError(guild_id, "CancelPin", e, {
						channel_id: msg.channel_id,
						message_id: msg.message_reference?.message_id,
					});
				});
		}
	}
}

export { applyAutodelete };
