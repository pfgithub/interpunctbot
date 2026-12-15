// Sample: `autodelete list` in the new style (plans/ux-style.md, "Lists"). One container:
// a heading with the count, one line per rule, how to remove and add rules, and Previous /
// Next buttons when there is more than one page. A page press reads the rules again and
// updates the message in place. With no rules it says so and how to add one. Private on
// slash; on text a public reply.

import {
	denial,
	inServer,
	container,
	fail,
	layout,
	md,
	pageButtons,
	pageOf,
	raw,
	reply,
	route,
	separator,
	textBlock,
	update,
	type Command,
	type Layout,
	type GuildCtx,
	type InServer,
	type Response,
	type Text,
} from "../../../src/bot/framework";
import { pausedNote } from "../../../src/bot/features/autodelete/pause";
import { formatRule } from "../../../src/bot/features/autodelete/format-rule";
import { loadRules } from "../../../src/bot/features/autodelete/storage";
import { commandRef } from "../../../src/bot/framework/naming";

const manageServer: InServer = { guild: true, runner: ["manage_server"] };

async function page(ctx: GuildCtx, wanted: number): Promise<Layout> {
	const rules = await loadRules(ctx.guild.id);
	const remove = await commandRef(
		ctx,
		"autodelete remove",
		"autodelete remove",
	);
	const add = await commandRef(
		ctx,
		"autodelete add channel",
		"autodelete add channel",
	);
	if (!rules.length)
		return layout([
			container({}, [
				textBlock(raw("**Autodelete rules**")),
				textBlock(
					md`This server has no autodelete rules. To delete messages in a channel after a time, use ${add}.`,
				),
			]),
		]);
	const { items: shown, page: n, pages } = pageOf(rules, wanted);
	const lines = shown.map(
		(r) => `**${r.id}.** ${formatRule(r)}${pausedNote(r)}`,
	);
	const count = `${rules.length} ${rules.length === 1 ? "rule" : "rules"}`;
	return layout([
		container({}, [
			textBlock(raw(`**Autodelete rules** · ${count}`)),
			textBlock(raw(lines.join("\n"))),
			separator(),
			textBlock(
				md`To remove a rule, use ${remove} with its number. To add a rule, use ${add}.`,
			),
			...pageButtons(n, pages, (p) => pageRoute.id(String(p))),
		]),
	]);
}

async function run(ctx: GuildCtx): Promise<Response> {
	return reply(await page(ctx, 1), {
		visibility: ctx.surface === "text" ? "public" : "private",
	});
}

export const pageRoute = route<number>({
	prefix: "UXADLIST",
	parse: ([n]) => {
		const wanted = Number(n);
		return Number.isInteger(wanted) && wanted >= 1 ? wanted : undefined;
	},
	async handle(ctx, n) {
		const no: Text | undefined = await denial(
			ctx,
			manageServer,
			"see the autodelete rules",
		);
		// the denial covers outside servers too (manageServer needs one)
		if (no || !inServer(ctx))
			return fail(no ?? raw("This only works in a server."));
		return update(await page(ctx, n));
	},
});

/** `autodelete list` with the sample's answer; its name, arguments, docs and checks stay. */
export function autodeleteListSample(original: Command): Command {
	return { ...original, run };
}
