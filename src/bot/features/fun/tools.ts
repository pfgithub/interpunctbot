// time (a Discord timestamp) and color (a square of a color).

import { arg, command, escapeNoPings, fail, raw, reply } from "../../framework";
import { fun } from "./requires";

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
		examples: [
			{ in: "time", out: "December 11, 2026 9:00 AM" },
			{
				in: "time ET",
				out: "{Emoji|failure} Time zones aren't supported yet: send it without one.",
			},
		],
	},
	args: {
		timezone: arg.words({ description: "A time zone (not supported yet)" }),
	},
	requires: fun,
	run: (ctx, { timezone }) =>
		timezone.trim()
			? fail("Time zones aren't supported yet: send it without one.")
			: reply(raw(`<t:${Math.floor(ctx.now() / 1000)}>`)),
});

export const color = command({
	name: "color",
	slash: false,
	docs: {
		args: { hex: "hex code" },
		path: "/help/fun/color",
		description: "Show a square of a color from its hex code.",
		examples: [
			{
				in: "color #ff8800",
				out: "Color #ff8800: https://dummyimage.com/300x300/%23ff8800/fff&text=%23ff8800",
			},
		],
	},
	args: { hex: arg.word({ description: "The color, like #ff8800" }) },
	requires: fun,
	run(_ctx, { hex }) {
		const code = hex.replace("#", "");
		const inUrl = escapeNoPings(encodeURIComponent("#" + code));
		return reply(
			raw(
				`Color #${escapeNoPings(code)}: https://dummyimage.com/300x300/${inUrl}/fff&text=${inUrl}`,
			),
		);
	},
});
