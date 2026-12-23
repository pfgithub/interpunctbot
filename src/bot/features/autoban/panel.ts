// `/autoban` (or `ip!autoban`, and the /settings page): the words that get a member banned
// when they join with one in their name, a menu to remove some, and Add words (a form, one
// word per line), and the channel where the bot says who it banned (join.ts). Says when the
// bot can't ban, so the list doesn't look like it works when it doesn't. The old `autoban add`, `autoban list` and `autoban clear` say where to go
// (removed.ts).

import { ChannelType } from "discord-api-types/v10";
import { openSettings } from "../settings";
import {
	elementPageButtons,
	pageOf,
	areaHeader,
	type SettingsArea,
	button,
	cantPostIn,
	channelMention,
	channelSelect,
	code,
	command,
	container,
	element,
	labelled,
	layout,
	modal,
	row,
	section,
	ACCENT,
	select,
	textBlock,
	textInput,
	type Catalog,
	type Command,
	type GuildCtx,
	type InServer,
	type Plain,
	type Response,
	type Text,
	userPlain,
	warning,
	MAX_SELECT_OPTIONS,
	MAX_SELECT_OPTION_TEXT,
} from "../../framework";
import {
	addAutobanWords,
	loadAutoban,
	loadAutobanWords,
	removeAutobanWords,
	saveAutobanChannel,
} from "./storage";
import type { ChannelId } from "../../../lib/snowflake";
import { botCanBan } from "./can-ban";
import { truncate } from "../../../lib/text";

/**
 * `page`: which 25 words the Remove words menu lists (unset: the first); `channel`: where
 * the bot says who it banned.
 */
type State = {
	words: string[];
	page?: number;
	channel?: ChannelId;
	/** the words Remove words took off last, for Undo, until the next press */
	removed?: string[];
	/** what Add words did last, until the next press */
	added?: { added: string[]; already: string[] };
};

const loadState = async (guildId: string): Promise<State> => {
	const { words, channel } = await loadAutoban(guildId);
	return { words, ...(channel ? { channel } : {}) };
};
type Msg =
	| { t: "add" }
	| { t: "remove"; values: string[] }
	| { t: "undo" }
	| { t: "page"; page: number }
	| { t: "channel"; values: string[] }
	| { t: "settings" };

const requires: InServer = {
	guild: true,
	runner: ["manage_server", "ban_members"],
};

/** How much of each word the list shows, as a select option's label does. */
const SHOWN_MAX = 100;

/**
 * The words on this page, in code style, then how many the other pages hold: the whole
 * list could be longer than a message can hold.
 */
function listText(ctx: GuildCtx, words: string[], listed: string[]) {
	return ctx.t.autoban.panel.list(
		words.length,
		listed.map((w) => code(truncate(w, SHOWN_MAX))),
		words.length - listed.length,
	);
}

function render(state: State, ctx: GuildCtx) {
	const { words } = state;
	// the state counts pages from 0
	const {
		items: listed,
		page,
		pages,
		first,
	} = pageOf(words, (state.page ?? 0) + 1, MAX_SELECT_OPTIONS);
	const cantBan =
		words.length > 0 && botCanBan(ctx.guilds, ctx.guild.id) === false;
	const said = state.added && addedText(ctx.t, state.added);
	return layout<Msg>([
		...areaHeader<Msg>(
			ctx.t,
			autobanArea,
			{ t: "settings" },
			ctx.t.autoban.panel.about,
		),
		...(said ? [textBlock(said)] : []),
		...(state.removed?.length
			? [
					section<Msg>(
						ctx.t.autoban.panel.removed(
							codeList(ctx.t, state.removed),
						),
						button({
							label: ctx.t.autoban.panel.undo,
							emoji: "↩️",
							on: { t: "undo" },
						}),
					),
				]
			: []),
		// green while it bans, orange when it can't (the warning inside), grey with no words
		container<Msg>(
			{
				accent: cantBan
					? ACCENT.warning
					: words.length
						? ACCENT.on
						: ACCENT.off,
			},
			[
				textBlock(
					words.length
						? listText(ctx, words, listed)
						: ctx.t.autoban.panel.empty,
				),
				...(cantBan ? [textBlock(ctx.t.autoban.panel.cantBan)] : []),
				...(words.length
					? [
							row<Msg>(
								select({
									placeholder: ctx.t.autoban.panel.remove,
									max: listed.length,
									options: listed.map((w, i) => ({
										label: userPlain(
											w.slice(0, MAX_SELECT_OPTION_TEXT),
										),
										value: String(first + i),
									})),
									on: { t: "remove", values: [] },
								}),
							),
							...elementPageButtons<Msg>(
								ctx.t,
								page,
								pages,
								(n) => ({ t: "page", page: n - 1 }),
								ctx.t.autoban.panel.pageLabel(
									first + 1,
									first + listed.length,
									words.length,
								),
							),
						]
					: []),
			],
		),
		row<Msg>(
			button({
				label: ctx.t.autoban.panel.add,
				emoji: "➕",
				style: "primary",
				on: { t: "add" },
			}),
		),
		textBlock(
			state.channel
				? ctx.t.autoban.panel.channel(channelMention(state.channel))
				: ctx.t.autoban.panel.noChannel,
		),
		row<Msg>(
			channelSelect({
				placeholder: ctx.t.autoban.panel.channelPlaceholder,
				channelTypes: [ChannelType.GuildText],
				min: 0,
				max: 1,
				defaults: state.channel ? [state.channel] : [],
				on: { t: "channel", values: [] },
			}),
		),
	]);
}

/** Words in code style, as a list ("`a`, `b` and `c`"). */
const codeList = (t: Catalog, ws: readonly string[]): Text =>
	t.framework.format.listText(
		ws.map((w) => code(truncate(w, SHOWN_MAX))),
		"and",
	);

/** What Add words did: the words added, and those listed already (undefined: none typed). */
function addedText(
	t: Catalog,
	{ added, already }: { added: string[]; already: string[] },
): Text | undefined {
	const a = added.length
		? t.autoban.added.added(codeList(t, added))
		: undefined;
	const b = already.length
		? t.autoban.added.already(codeList(t, already))
		: undefined;
	return a && b ? t.autoban.added.both(a, b) : (a ?? b);
}

const form = (t: Catalog) =>
	modal<Msg>({
		title: t.autoban.form.title,
		items: [
			labelled({
				label: t.autoban.form.label,
				description: t.autoban.form.description,
				key: "words",
				input: textInput({
					style: "paragraph",
					maxLength: 2000,
					placeholder: t.autoban.form.placeholder,
				}),
			}),
		],
		on: { t: "add" },
	});

export const autobanPanel = element<State, Msg, InServer>({
	kind: "AUTOBAN",
	home: (ctx) => loadState(ctx.guild.id),
	openedBy: { slash: "autoban", text: "autoban" },
	requires,
	encode: (msg) => (msg.t === "page" ? ["p", String(msg.page)] : [msg.t[0]!]),
	decode([tag, ...values]) {
		if (tag === "a") return { t: "add" };
		if (tag === "p") {
			const page = Number(values[0]);
			return Number.isInteger(page) && page >= 0
				? { t: "page", page }
				: undefined;
		}
		if (tag === "r") return { t: "remove", values };
		if (tag === "c") return { t: "channel", values };
		if (tag === "s") return { t: "settings" };
		if (tag === "u") return { t: "undo" };
		return undefined;
	},
	render,
	async update(prev, msg, ctx) {
		const guildId = ctx.guild.id;
		// Undo and Add words' note are for the press right after
		const { removed, added: _, ...state } = prev;
		switch (msg.t) {
			case "settings":
				return { response: await openSettings(ctx) };
			case "page":
				return { state: { ...state, page: msg.page } };
			case "channel": {
				// the channel menu's value; none chosen: nowhere
				const channel = msg.values[0] as ChannelId | undefined;
				const refused = channel && cantPostIn(ctx, channel);
				// cantPostIn's sentence is the framework's markdown
				if (refused)
					return {
						response: warning(ctx.t.autoban.cantPost(refused)),
					};
				await saveAutobanChannel(guildId, channel);
				return { state: await loadState(guildId) };
			}
			case "remove": {
				// the words as this message listed them, removed by what they say
				const gone = new Set(
					msg.values.flatMap((v) => {
						const w = state.words[Number(v)];
						return w === undefined ? [] : [w];
					}),
				);
				return {
					state: {
						...state,
						words: await removeAutobanWords(guildId, gone),
						removed: [...gone],
					},
				};
			}
			case "add": {
				if (!ctx.input?.fields.has("words"))
					return { modal: form(ctx.t) };
				const typed = ctx.input
					.text("words")
					.split("\n")
					.map((w) => w.trim())
					.filter((w) => w);
				const { words, added, already } = await addAutobanWords(
					guildId,
					typed,
				);
				return {
					state: {
						...state,
						words,
						page: 0,
						added: { added, already },
					},
				};
			}
			case "undo": {
				if (!removed?.length) return { state };
				const { words } = await addAutobanWords(guildId, removed);
				return { state: { ...state, words } };
			}
		}
	},
});

export const autobanCommand: Command = command({
	name: "autoban",
	docs: {
		path: "/help/administration/autoban",
		description: (t) => t.autoban.command.description,
		extendedDescription: (t) => t.autoban.command.extendedDescription,
		examples: [],
	},
	args: {},
	requires,
	async run(ctx) {
		return autobanPanel.create(ctx, await loadState(ctx.guild.id), {
			visibility: "private",
		});
	},
});

/** /settings: the page, in place of the pressed message. */
async function autobanPage(ctx: GuildCtx): Promise<Response> {
	return autobanPanel.swapIn(ctx, await loadState(ctx.guild.id));
}

async function autobanSummary(ctx: GuildCtx): Promise<Plain> {
	const n = (await loadAutobanWords(ctx.guild.id)).length;
	return n ? ctx.t.autoban.area.summary(n) : ctx.t.autoban.area.off;
}

/** Its part of /settings. */
export const autobanArea: SettingsArea = {
	id: "autoban",
	tag: "x",
	icon: "🚫",
	name: (t) => t.autoban.area.name,
	order: 60,
	open: autobanPage,
	summary: autobanSummary,
	requires: { guild: true, runner: ["ban_members"] },
};
