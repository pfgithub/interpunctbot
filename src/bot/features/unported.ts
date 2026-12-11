// Event hooks of features that aren't on the framework yet: small adapters that hand the
// raw payloads to their old handlers as discord.js structures (src/legacy.ts). Each goes
// with its feature's port: tickets (G5), pinbottom (G9), quickrank (G6).

import client from "../../../bot";
import { sendPinBottom } from "../../commands/pinbottom";
import {
	onMessage as ticketMessage,
	onMessageReactionAdd as ticketReactionAdd,
} from "../../commands/ticket";
import Database from "../../Database";
import { rankingMessageReactionAdd } from "../../events/quickrankReactions";
import type Info from "../../Info";
import { legacyMessage, legacyReaction } from "../../legacy";
import { log } from "../../log";
import type { Feature } from "../framework";

export const ticketHooks: Feature = {
	name: "tickets (old hooks)",
	events: {
		// transcripts copy the bots' messages too
		message: {
			ignored: true,
			async run(raw) {
				if (!raw.guild_id) return;
				const msg = await legacyMessage(raw);
				if (msg) await ticketMessage(msg, new Database(raw.guild_id));
			},
		},
		async reactionAdd(raw) {
			const r = await legacyReaction(raw);
			return (
				!!r &&
				(await ticketReactionAdd(
					r.reaction,
					r.user,
					new Database(raw.guild_id!),
				))
			);
		},
	},
};

export const pinbottomHooks: Feature = {
	name: "pinbottom (old hook)",
	events: {
		message: {
			async run(raw) {
				if (!raw.guild_id) return;
				// sendPinBottom reads only these from an Info
				const info = {
					db: new Database(raw.guild_id),
					message: { client },
				} as unknown as Info;
				try {
					await sendPinBottom(info, raw.channel_id);
				} catch (e) {
					// a channel it can't post in any more must not stop the command
					log.warn("pinbottom failed", { err: e });
				}
			},
		},
	},
};

export const quickrankHooks: Feature = {
	name: "quickrank (old hook)",
	events: {
		async reactionAdd(raw) {
			const r = await legacyReaction(raw);
			return (
				!!r &&
				(await rankingMessageReactionAdd(
					r.reaction,
					r.user,
					new Database(raw.guild_id!),
				))
			);
		},
	},
};
