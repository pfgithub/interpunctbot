// Checking a ticket text the panel stores: what it may ping is decided when it's set, by who
// sets it. The staff ping is the staff roles' mentions alone, so it has no @everyone or
// @here to take out.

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

/**
 * The welcome message to store and what it may ping: @everyone and @here only if its
 * setter has Mention Everyone (otherwise they're taken out, with a warning), then as
 * vetMentions.
 */
export function vetStoredText(
	ctx: Ctx,
	text: string,
): { text: string; mentions: AllowedMentions | undefined; warnings: Text[] } {
	const said = ctx.t.tickets.storedText;
	const vetted = withoutUnsendable(ctx, text, "everyone");
	const everyone = vetted.removed ? [said.everyone(said.welcomeMessage)] : [];
	const { mentions, warnings } = vetMentions(ctx, vetted.text);
	return {
		text: vetted.text,
		mentions,
		warnings: [...everyone, ...warnings],
	};
}

/**
 * What a ticket text to store (the welcome message, the staff ping) may ping: the roles
 * its setter could ping (a warning names the others); undefined for no text.
 */
export function vetMentions(
	ctx: Ctx,
	text: string,
): { mentions: AllowedMentions | undefined; warnings: Text[] } {
	if (!text) return { mentions: undefined, warnings: [] };
	const mentions = setterMentions(ctx, text);
	const unpinged = unpingedRoles(text, mentions);
	return {
		mentions,
		warnings: unpinged.length
			? [
					ctx.t.tickets.storedText.unpinged(
						unpinged.map((id) =>
							mention({ role: id, ping: false }),
						),
					),
				]
			: [],
	};
}
