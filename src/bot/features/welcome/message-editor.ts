// Apps → Edit message on a posted welcome or goodbye message: the same form as
// the panel's, which changes the setting and that message too.

import {
	userMarkdown,
	type Catalog,
	checkDesign,
	checkRequires,
	type Ctx,
	designGist,
	designLayout,
	type FetchedMessage,
	layout,
	manageServer,
	type Modal,
	openModal,
	reply,
	type Response,
	route,
	textBlock,
	textWithMentions,
	type View,
	channelMention,
	designTexts,
	fillMember,
	fitToPost,
	joinText,
	slashMention,
	Plain,
} from "../../framework";
import { globalConfig } from "../../../config";
import { loadMemberMessage, type Which } from "./storage";
import type { ChannelId, GuildId, MessageId } from "../../../lib/snowflake";
import { pingUsers } from "../../../lib/allowed-mentions";

import {
	WHICH,
	form,
	canSwitch,
	isOn,
	loadSide,
	readForm,
	save,
	type Side,
	textProblem,
} from "./member-message";

/**
 * What {Mention} and {Name} were in `text`, if it is `template` filled in ({Mention} a user
 * mention, {Name} any text, each the same wherever it repeats); undefined if it isn't.
 * Matched part by part, not as a pattern made from the template (stored text): the first
 * {Name} is the one free choice, tried shortest first.
 */
function matchTemplate(
	template: string,
	text: string,
): { mention?: string; name?: string } | undefined {
	// literals at even indexes, placeholders at odd ones
	const parts = template.split(/(\{Mention\}|\{Name\})/);
	const go = (
		i: number,
		at: number,
		found: { mention?: string; name?: string },
	): { mention?: string; name?: string } | undefined => {
		const literal = parts[i]!;
		if (!text.startsWith(literal, at)) return undefined;
		at += literal.length;
		if (i === parts.length - 1)
			return at === text.length ? found : undefined;
		const placeholder = parts[i + 1];
		const known = placeholder === "{Mention}" ? found.mention : found.name;
		if (known !== undefined)
			return text.startsWith(known, at)
				? go(i + 2, at + known.length, found)
				: undefined;
		if (placeholder === "{Mention}") {
			const mention = /^<@!?\d+>/.exec(text.slice(at))?.[0];
			return mention === undefined
				? undefined
				: go(i + 2, at + mention.length, { ...found, mention });
		}
		for (let end = at; end <= text.length; end++) {
			const r = go(i + 2, end, { ...found, name: text.slice(at, end) });
			if (r) return r;
		}
		return undefined;
	};
	return go(0, 0, {});
}

/** The text a posted message shows: a layout's texts one per line, else its content. */
function postedText(t: Catalog, m: FetchedMessage): string | undefined {
	if (!m.layout) return m.content;
	const d = checkDesign(t, m.layout);
	return d instanceof Plain ? undefined : designGist(d);
}

type Posted = {
	w: Which;
	side: Side;
	/** what {Mention} and {Name} were in it (undefined: its text didn't have them) */
	mention?: string;
	name?: string;
};

/** If `m` is the welcome or goodbye message as it was posted: which one, and for whom. */
async function postedMemberMessage(
	ctx: Ctx,
	guildId: GuildId,
	m: FetchedMessage,
): Promise<Posted | undefined> {
	const text = postedText(ctx.t, m);
	if (text === undefined) return undefined;
	for (const w of WHICH) {
		const side = await loadSide(ctx, guildId, w);
		if (!side.message || side.channel !== m.channelId) continue;
		const found = matchTemplate(
			side.design ? designGist(side.design) : side.message,
			text,
		);
		if (found) return { w, side, ...found };
	}
	return undefined;
}

/**
 * Edit message on a welcome or goodbye message as it was posted: the form for the setting
 * (for someone who may change it), so the next one changes, and this one with it.
 * Undefined for any other message.
 */
export async function memberMessageEditor(
	ctx: Ctx,
	m: FetchedMessage,
): Promise<Response | undefined> {
	if (!ctx.guild || m.authorId !== ctx.guilds.botUserId) return undefined;
	const denied = await checkRequires(manageServer, ctx, {
		ownerIds: globalConfig.owners,
	});
	if (denied) return undefined;
	const posted = await postedMemberMessage(ctx, ctx.guild.id, m);
	if (!posted) return undefined;
	// a route's form: its custom_id is set, so no `on` is left to resolve
	return openModal(
		form(ctx.t, posted.w, posted.side, {
			customId: memberMessageEditRoute.id(posted.w, m.channelId, m.id),
		}) as Modal,
	);
}

/** The form from Edit message: saves the setting, then shows the opened message anew. */
export const memberMessageEditRoute = route({
	prefix: "MEMBERMSGEDIT",
	requires: manageServer,
	parse: ([w = "", channelId = "", messageId = ""]) => {
		const which = WHICH.find((x) => x === w);
		// the ids the bot put in its own custom_id
		return which
			? {
					w: which,
					channelId: channelId as ChannelId,
					messageId: messageId as MessageId,
				}
			: undefined;
	},
	async handle(ctx, { w, channelId, messageId }): Promise<Response> {
		const guildId = ctx.guild.id;
		const read = readForm(ctx);
		const m = await ctx.discord.fetchMessage(channelId, messageId);
		// matched against the setting before this change
		const posted = m && (await postedMemberMessage(ctx, guildId, m));
		await save(guildId, w, read.side);
		// the form doesn't turn it off or on: as the panel left it
		const paused = (await loadMemberMessage(guildId, w))?.paused;
		const s: Side = { ...read.side, ...(paused ? { paused } : {}) };
		const words = ctx.t.welcome.which[w];
		// what can't be posted isn't put in the posted message either: it stays as it was,
		// and the reply says why
		const problem = !!s.setterCantPost || !!textProblem(ctx.t, s);
		const on = isOn(s) && !problem;
		let redone = false;
		// the new text can be filled in for this message's member only with what the old
		// one showed of them
		const texts = s.design ? designTexts(s.design) : [s.message];
		const fillable =
			!!posted &&
			texts.every(
				(t: string) =>
					(posted.mention !== undefined ||
						!t.includes("{Mention}")) &&
					(posted.name !== undefined || !t.includes("{Name}")),
			);
		if (m && posted && on && fillable) {
			const fill = (t: string) =>
				fillMember(t, {
					mention: posted.mention ?? "",
					name: posted.name ?? "",
				});
			const text = (t: string) =>
				textWithMentions(userMarkdown(t), pingUsers());
			// cut to fit as events.ts posts it
			const plain = fitToPost(fill(s.message));
			const view: View = s.design
				? designLayout(s.design, (t) => text(fill(t)))
				: m.layout
					? // a fancy message can't go back to plain: its text in a layout
						layout([textBlock(text(plain))])
					: { text: text(plain) };
			await ctx.discord.edit(m.channelId, m.id, view);
			redone = true;
		}
		const said = problem
			? []
			: [
					on && s.channel
						? words.savedOn(
								channelMention(s.channel),
								redone ? "changed" : posted ? "kept" : "none",
							)
						: paused && canSwitch(s)
							? words.savedTurnedOff(slashMention("welcome"))
							: words.savedOff(!!s.channel),
				];
		return reply(joinText([...said, ...read.notes], "\n"), {
			visibility: "private",
			tone: on ? "success" : "warning",
			saved: true,
		});
	},
});
