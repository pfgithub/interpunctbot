// time (a Discord timestamp) and color (a box in the color, with its values and a square
// of it).

import {
	arg,
	command,
	container,
	escapeNoPings,
	fail,
	layout,
	reply,
	userMarkdown,
	section,
	thumbnail,
	funOn,
} from "../../framework";

/** A hex color as six lowercase digits, from #rgb or #rrggbb (the # optional); undefined if it isn't one. */
function hexColor(typed: string): string | undefined {
	const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(typed.trim());
	if (!m) return undefined;
	const digits = m[1]!.toLowerCase(); // the pattern has one group
	return digits.length === 3
		? [...digits].map((c) => c + c).join("")
		: digits;
}

export const time = command({
	name: "time",
	slash: false,
	docs: {
		args: { timezone: { hidden: true } },
		path: "/help/time",
		description: (t) => t.fun.time.description,
		extendedDescription: (t) => t.fun.time.extendedDescription,
		examples: (t) => t.fun.time.examples,
	},
	args: {
		timezone: arg.words({ description: (t) => t.fun.time.timezone }),
	},
	requires: funOn,
	run: (ctx, { timezone }) =>
		timezone.trim()
			? fail(ctx.t.fun.time.noTimeZones)
			: reply(ctx.t.fun.time.now(Math.floor(ctx.now() / 1000))),
});

export const color = command({
	name: "color",
	slash: false,
	docs: {
		args: { hex: (t) => t.fun.color.label },
		path: "/help/fun/color",
		description: (t) => t.fun.color.description,
		examples: (t) => t.fun.color.examples,
	},
	args: { hex: arg.word({ description: (t) => t.fun.color.hex }) },
	requires: funOn,
	run(ctx, { hex }) {
		const t = ctx.t.fun.color;
		const digits = hexColor(hex);
		if (digits === undefined)
			return fail(
				// what the member typed, escaped so it pings nobody
				t.notAColor(userMarkdown(escapeNoPings(hex))),
			);
		const value = parseInt(digits, 16);
		const [r, g, b] = [value >> 16, (value >> 8) & 0xff, value & 0xff];
		return reply(
			layout([
				container({ accent: value }, [
					section(
						[t.heading(digits), t.values(r, g, b)],
						thumbnail(
							`https://dummyimage.com/300x300/${digits}/${digits}.png`,
							{ description: t.square(digits) },
						),
					),
				]),
			]),
		);
	},
});
