// Sample: `autodelete list` in the new style (plans/ux-style.md, "Lists"). One container:
// a heading with the count, one line per rule, how to remove and add rules, and Previous /
// Next buttons when there is more than one page. A page press reads the rules again and
// updates the message in place. With no rules it says so and how to add one. Private on
// slash; on text a public reply.

import {
	button,
	container,
	fail,
	layout,
	md,
	raw,
	reply,
	route,
	row,
	separator,
	textBlock,
	update,
	type Command,
	type Layout,
	type Ctx,
	type Requires,
	type Response,
	type Text,
} from "../../framework";
import { pausedNote } from "../autodelete/pause";
import { printrule } from "../autodelete/rules";
import { listRules } from "../autodelete/storage";
import { commandRef, denied } from "./style";

export const PAGE_SIZE = 10;
const manageBot: Requires = { guild: true, runner: ["manage_bot"] };

async function page(ctx: Ctx, wanted: number): Promise<Layout> {
	const rules = await listRules(ctx.guild!.id);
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
	const pages = Math.ceil(rules.length / PAGE_SIZE);
	const n = Math.min(Math.max(wanted, 1), pages);
	const shown = rules.slice((n - 1) * PAGE_SIZE, n * PAGE_SIZE);
	const lines = shown.map(
		(r) => `**${r.id}.** ${printrule(r)}${pausedNote(r)}`,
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
			...(pages > 1
				? [
						row(
							button({
								label: "Previous",
								emoji: "◀️",
								style: "secondary",
								disabled: n === 1,
								customId: pageRoute.id(String(n - 1)),
							}),
							button({
								label: `Page ${n} of ${pages}`,
								style: "secondary",
								disabled: true,
								customId: pageRoute.id("0"),
							}),
							button({
								label: "Next",
								emoji: "▶️",
								style: "secondary",
								disabled: n === pages,
								customId: pageRoute.id(String(n + 1)),
							}),
						),
					]
				: []),
		]),
	]);
}

async function run(ctx: Ctx): Promise<Response> {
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
		const no: Text | undefined = await denied(
			ctx,
			manageBot,
			"see the autodelete rules",
		);
		if (no) return fail(no);
		return update(await page(ctx, n));
	},
});

/** `autodelete list` with the sample's answer; its name, arguments, docs and checks stay. */
export function autodeleteListSample(original: Command): Command {
	return { ...original, run };
}
