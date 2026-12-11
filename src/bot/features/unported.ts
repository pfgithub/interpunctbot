// Event hooks of features that aren't on the framework yet: small adapters that hand the
// raw payloads to their old handlers as discord.js structures (src/legacy.ts). Each goes
// with its feature's port: quickrank (G6).

import Database from "../../Database";
import { rankingMessageReactionAdd } from "../../events/quickrankReactions";
import { legacyReaction } from "../../legacy";
import type { Feature } from "../framework";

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
