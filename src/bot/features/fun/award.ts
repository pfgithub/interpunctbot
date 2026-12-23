// award: a certificate-style award for someone, as a gold card.

import {
	arg,
	command,
	container,
	docsUsage,
	escapeNoPings,
	layout,
	mention,
	reply,
	textBlock,
	userMarkdown,
	funOn,
} from "../../framework";

/** The certificate's accent: gold, like the medal. */
const GOLD = 0xf0b232;

export const award = command({
	name: "award",
	slash: false,
	docs: {
		path: "/help/fun/award",
		description: (t) => t.fun.award.description,
		examples: (t) => t.fun.award.examples,
	},
	args: {
		user: arg.user({}),
		award: arg.words({}),
	},
	requires: { ...funOn, guild: true },
	async run(ctx, { user, award: text }) {
		if (!text) return await docsUsage(ctx, "/help/fun/award");
		return reply(
			layout([
				container({ accent: GOLD }, [
					textBlock(
						ctx.t.fun.award.certificate(
							mention({ user: user.id, ping: false }),
							// the member's text, escaped so it pings nobody
							userMarkdown(escapeNoPings(text)),
						),
					),
				]),
			]),
		);
	},
});
