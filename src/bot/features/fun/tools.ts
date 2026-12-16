// time (a Discord timestamp) and color (a box in the color, with its values and a square
// of it).

import {
	arg,
	command,
	container,
	escapeNoPings,
	fail,
	layout,
	raw,
	reply,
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
		description:
			"Show the current date and time, in each reader's own time zone.",
		extendedDescription:
			"{Interpunct} replies with a Discord timestamp, which Discord shows in each reader's time zone.",
		examples: ["time", "time ET"],
	},
	args: {
		timezone: arg.words({ description: "A time zone (not supported yet)" }),
	},
	requires: funOn,
	run: (ctx, { timezone }) =>
		timezone.trim()
			? fail("Time zones aren't supported yet: send it without one.")
			: reply(raw(`<t:${Math.floor(ctx.now() / 1000)}:F>`)),
});

export const color = command({
	name: "color",
	slash: false,
	docs: {
		args: { hex: "hex code" },
		path: "/help/fun/color",
		description:
			"Show a color from its hex code, with its red, green and blue values.",
		examples: ["color #ff8800"],
	},
	args: { hex: arg.word({ description: "The color, like #ff8800 or #f80" }) },
	requires: funOn,
	run(_ctx, { hex }) {
		const digits = hexColor(hex);
		if (digits === undefined)
			return fail(
				raw(
					`${escapeNoPings(hex)} isn't a hex color. Give one like #ff8800 or #f80.`,
				),
			);
		const value = parseInt(digits, 16);
		const [r, g, b] = [value >> 16, (value >> 8) & 0xff, value & 0xff];
		return reply(
			layout([
				container({ accent: value }, [
					section(
						[
							raw(`## #${digits}`),
							raw(`Red ${r} · green ${g} · blue ${b}`),
						],
						thumbnail(
							`https://dummyimage.com/300x300/${digits}/${digits}.png`,
							{ description: `A square of #${digits}` },
						),
					),
				]),
			]),
		);
	},
});
