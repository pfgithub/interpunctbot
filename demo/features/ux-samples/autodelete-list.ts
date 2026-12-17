// Sample: `autodelete list` in the new style (plans/ux-style.md rule 14). One container:
// a heading with the count, one line per rule, how to remove and add rules, and Previous /
// Next buttons when there is more than one page. A page press reads the rules again and
// updates the message in place. With no rules it says so and how to add one. Private on
// slash; on text a public reply.

import {
	callOf,
	channelMention,
	denial,
	inServer,
	container,
	fail,
	layout,
	manageServer,
	markup,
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
	type Response,
	type Text,
	markdownOf,
} from "../../../src/bot/framework";
import { plain } from "../../../src/bot/framework/i18n";
// the catalog's types: the rule texts below read t.autodelete
import type {} from "../../../src/bot/catalogs";
import { ruleSentence } from "../../../src/bot/features/autodelete/format-rule";
import {
	loadRules,
	type AutodeleteRule,
} from "../../../src/bot/features/autodelete/storage";
import { autodeleteCommand } from "../../../src/bot/features/autodelete/panel";

/**
 * A rule in one line: a delete rule's sentence, as on the panel's page; other rules their
 * card's first line.
 */
function ruleLine(ctx: GuildCtx, r: AutodeleteRule): string {
	const words = ctx.t.autodelete.panel;
	if (r.type === "publish")
		return markdownOf(words.publishHead(channelMention(r.channel)));
	if (r.type === "inert") return markdownOf(words.inertHead);
	return markdownOf(ruleSentence(ctx.t, r, r.disabled));
}

async function page(ctx: GuildCtx, wanted: number): Promise<Layout> {
	const rules = await loadRules(ctx.guild.id);
	// rules are added, changed and removed in the /autodelete panel
	const panel = await callOf(ctx, autodeleteCommand);
	if (!rules.length)
		return layout([
			container({}, [
				textBlock(raw("**Autodelete rules**")),
				textBlock(
					markup`This server has no autodelete rules. To delete messages in a channel after a time, use ${panel}.`,
				),
			]),
		]);
	const { items: shown, page: n, pages } = pageOf(rules, wanted);
	const lines = shown.map((r) => `**${r.id}.** ${ruleLine(ctx, r)}`);
	const count = `${rules.length} ${rules.length === 1 ? "rule" : "rules"}`;
	return layout([
		container({}, [
			textBlock(raw(`**Autodelete rules** · ${count}`)),
			textBlock(raw(lines.join("\n"))),
			separator(),
			textBlock(markup`To add, change or remove a rule, use ${panel}.`),
			...pageButtons(ctx.t, n, pages, (p) => pageRoute.id(String(p))),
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
			plain`see the autodelete rules`,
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
