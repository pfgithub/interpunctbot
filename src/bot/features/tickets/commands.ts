// The check of a stored ticket text (the welcome message, the staff ping) that the panel
// uses. The old setup commands' notices are in moved.ts.

import {
	unpingedRoles,
	type AllowedMentions,
} from "../../../lib/allowed-mentions";
import { setterMentions, withoutUnsendable, type Ctx } from "../../framework";

/**
 * A stored ticket text and what it may ping: @everyone and @here only if its setter has
 * Mention Everyone (otherwise they're taken out, with a warning), and the roles its setter
 * could ping (a warning names the others). Texts stored before this check keep pinging
 * what they mention.
 */
export function vetText(
	ctx: Ctx,
	text: string,
	what: string,
): { text: string; mentions: AllowedMentions | undefined; warnings: string[] } {
	const warnings: string[] = [];
	const vetted = withoutUnsendable(ctx, text, "everyone");
	if (vetted.removed)
		warnings.push(
			"To include @everyone or @here in " +
				what +
				", you must have permission to MENTION_EVERYONE.",
		);
	text = vetted.text;
	if (!text) return { text, mentions: undefined, warnings };
	const mentions = setterMentions(ctx, text);
	const unpinged = unpingedRoles(text, mentions);
	if (unpinged.length)
		warnings.push(
			unpinged.map((id) => "<@&" + id + ">").join(", ") +
				(unpinged.length === 1 ? " isn't" : " aren't") +
				" mentionable and you don't have permission to MENTION_EVERYONE, so " +
				(unpinged.length === 1 ? "it" : "they") +
				" won't be pinged.",
		);
	return { text, mentions, warnings };
}
