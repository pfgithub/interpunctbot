// Checking a ticket text the panel stores: what it may ping is decided when it's set, by who
// sets it.

import {
	unpingedRoles,
	type AllowedMentions,
} from "../../../lib/allowed-mentions";
import { setterMentions, withoutUnsendable, type Ctx } from "../../framework";

/**
 * A ticket text to store (the welcome message, the staff ping) and what it may ping:
 * @everyone and @here only if its setter has Mention Everyone (otherwise they're taken
 * out, with a warning), and the roles its setter could ping (a warning names the others).
 */
export function vetStoredText(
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
				", you need the **Mention Everyone** permission.",
		);
	text = vetted.text;
	if (!text) return { text, mentions: undefined, warnings };
	const mentions = setterMentions(ctx, text);
	const unpinged = unpingedRoles(text, mentions);
	if (unpinged.length)
		warnings.push(
			unpinged.map((id) => "<@&" + id + ">").join(", ") +
				(unpinged.length === 1 ? " isn't" : " aren't") +
				" mentionable and you don't have the **Mention Everyone** permission, so " +
				(unpinged.length === 1 ? "it" : "they") +
				" won't be pinged.",
		);
	return { text, mentions, warnings };
}
