// Event hooks of features that aren't on the framework yet: small adapters that hand the
// raw payloads to their old handlers as discord.js structures (src/legacy.ts). Each goes
// with its feature's port: tickets (G5), quickrank (G6).

import {
	onMessage as ticketMessage,
	onMessageReactionAdd as ticketReactionAdd,
} from "../../commands/ticket";
import Database from "../../Database";
import { rankingMessageReactionAdd } from "../../events/quickrankReactions";
import { legacyMessage, legacyReaction } from "../../legacy";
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
