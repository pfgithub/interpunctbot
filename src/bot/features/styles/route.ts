// The style samples' buttons and selects that only need an answer: `b|<name>` says what
// was pressed, `s|<kind>|<values…>` what was chosen, `e|<error>` answers with an error as
// a press gets it (errors.ts). Every answer is private. The interactive samples are
// elements (interactions.ts, games.ts, errors-panel.ts).

import {
	md,
	mention,
	raw,
	reply,
	route,
	type Ctx,
	type Text,
} from "../../framework";
import { funOn } from "./common";
import { ERRORS, errorSample } from "./errors";

/** What was chosen in a select of this kind, as mentions (none ping) or as text. */
function choices(ctx: Ctx, values: string[], kind: string): Text {
	const one = (v: string): Text => {
		// ids come from Discord (an entity select's values); anything else is shown as text
		if (!/^\d+$/.test(v) || kind === "string") return md`${v}`;
		if (kind === "channel") return raw(`<#${v}>`);
		const user =
			kind === "user" || (kind === "mentionable" && !!ctx.input?.user(v));
		return user
			? mention({ user: v, ping: false })
			: mention({ role: v, ping: false });
	};
	if (!values.length) return raw("nothing");
	return values
		.map(one)
		.reduce((all, t, i) => (i === 0 ? t : md`${all}, ${t}`));
}

/** A sample button's id: pressing it says it was pressed. */
export const press = (name: string): string => sampleRoute.id("b", name);

type Press =
	| { kind: "b" | "s"; name: string; values: string[] }
	| { kind: "e"; error: (typeof ERRORS)[number] };

export const sampleRoute = route({
	prefix: "STYLES",
	requires: funOn,
	parse([kind, name, ...values]): Press | undefined {
		if ((kind === "b" || kind === "s") && name)
			return { kind, name, values };
		const error = ERRORS.find((e) => e === name);
		if (kind === "e" && error) return { kind, error };
		return undefined;
	},
	handle(ctx, parsed) {
		if (parsed.kind === "e") return errorSample(ctx, parsed.error);
		const { kind, name, values } = parsed;
		if (kind === "b")
			return reply(
				md`You pressed ${name}. Only you can see this answer.`,
				{
					visibility: "private",
				},
			);
		return reply(
			md`You chose ${choices(ctx, values, name)} in the ${name} select menu.`,
			{ visibility: "private" },
		);
	},
});
