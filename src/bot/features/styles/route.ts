// The style samples' buttons and selects that only need an answer: `b|<name>` says what
// was pressed, `s|<kind>|<values…>` what was chosen, `e|<error>` answers with an error as
// a press gets it (errors.ts). Every answer is private. The interactive samples are
// elements (interactions.ts, games.ts, errors-panel.ts).

import {
	channelMention,
	mention,
	reply,
	route,
	userText,
	type Ctx,
	type Text,
} from "../../framework";
import { samplesRequire } from "./topic";
import { ERRORS, errorSample, type ErrorKind } from "./errors";
import { plainOf } from "../../framework";

/** The sample selects' kinds, as their custom_ids carry them. */
const SELECT_KINDS = [
	"string",
	"user",
	"role",
	"channel",
	"mentionable",
] as const;
type SelectKind = (typeof SELECT_KINDS)[number];

/** What was chosen in a select of this kind, as mentions (none ping) or as text. */
function choices(ctx: Ctx, values: string[], kind: SelectKind): Text {
	const one = (v: string): Text => {
		// ids come from Discord (an entity select's values); anything else is shown as text
		if (!/^\d+$/.test(v) || kind === "string") return userText(v);
		if (kind === "channel") return channelMention(v);
		const user =
			kind === "user" || (kind === "mentionable" && !!ctx.input?.user(v));
		return user
			? mention({ user: v, ping: false })
			: mention({ role: v, ping: false });
	};
	if (!values.length) return ctx.t.styles.route.nothing;
	return ctx.t.styles.route.choiceList(values.map(one));
}

/** The custom_id's tags after STYLES (on messages already posted, so they stay). */
const TAG = { press: "b", choice: "s", error: "e" } as const;

/** A sample button's id: pressing it says it was pressed. */
export const press = (name: string): string => sampleRoute.id(TAG.press, name);

/** A sample select's id: choosing says what was chosen (`kind`: the select's kind). */
export const choice = (kind: SelectKind): string =>
	sampleRoute.id(TAG.choice, kind);

/** A button that answers with an error sample as a press gets it. */
export const errorButton = (error: ErrorKind): string =>
	sampleRoute.id(TAG.error, error);

type Pressed =
	| { kind: "press"; name: string }
	| { kind: "choice"; select: SelectKind; values: string[] }
	| { kind: "error"; error: ErrorKind };

export const sampleRoute = route({
	prefix: "STYLES",
	requires: samplesRequire,
	parse([tag, name, ...values]): Pressed | undefined {
		if (name === undefined || name === "") return undefined;
		if (tag === TAG.press) return { kind: "press", name };
		const select = SELECT_KINDS.find((k) => k === name);
		if (tag === TAG.choice && select)
			return { kind: "choice", select, values };
		const error = ERRORS.find((e) => e === name);
		if (tag === TAG.error && error) return { kind: "error", error };
		return undefined;
	},
	handle(ctx, p) {
		switch (p.kind) {
			case "error":
				return errorSample(ctx, p.error);
			case "press":
				// the name the button's custom_id carries
				return reply(ctx.t.styles.route.pressed(p.name), {
					visibility: "private",
				});
			case "choice":
				return reply(
					ctx.t.styles.route.chose(
						choices(ctx, p.values, p.select),
						plainOf(ctx.t.styles.route.selectKinds[p.select]),
					),
					{ visibility: "private" },
				);
		}
	},
});
