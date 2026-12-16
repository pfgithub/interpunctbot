// Checking a ticket text the panel stores: what it may ping is decided when it's set, by who
// sets it.

import {
	unpingedRoles,
	type AllowedMentions,
} from "../../../lib/allowed-mentions";
import {
	mention,
	setterMentions,
	withoutUnsendable,
	type Ctx,
	type Text,
} from "../../framework";
import { plainOf } from "../../framework";

/**
 * A ticket text to store (the welcome message, the staff ping) and what it may ping:
 * @everyone and @here only if its setter has Mention Everyone (otherwise they're taken
 * out, with a warning), and the roles its setter could ping (a warning names the others).
 */
export function vetStoredText(
	ctx: Ctx,
	text: string,
	what: "welcomeMessage" | "staffPing",
): { text: string; mentions: AllowedMentions | undefined; warnings: Text[] } {
	const said = ctx.t.tickets.storedText;
	const warnings: Text[] = [];
	const vetted = withoutUnsendable(ctx, text, "everyone");
	if (vetted.removed) warnings.push(said.everyone(plainOf(said[what])));
	text = vetted.text;
	if (!text) return { text, mentions: undefined, warnings };
	const mentions = setterMentions(ctx, text);
	const unpinged = unpingedRoles(text, mentions);
	if (unpinged.length)
		warnings.push(
			said.unpinged(
				unpinged.map((id) => mention({ role: id, ping: false })),
			),
		);
	return { text, mentions, warnings };
}
