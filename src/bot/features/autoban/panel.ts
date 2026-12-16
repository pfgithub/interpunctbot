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
	channelSelect,
	inlineCode,
	command,
	container,
	element,
	labelled,
	layout,
	modal,
	raw,
	row,
	select,
	textBlock,
	textInput,
	type Command,
	type GuildCtx,
	type InServer,
	type Response,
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
import { botCanBan } from "./join";
import { plural, truncate } from "../../../lib/text";

/**
 * `page`: which 25 words the Remove words menu lists (unset: the first); `channel`: where
 * the bot says who it banned.
 */
type State = { words: string[]; page?: number; channel?: ChannelId };

const loadState = async (guildId: string): Promise<State> => {
	const { words, channel } = await loadAutoban(guildId);
	return { words, ...(channel ? { channel } : {}) };
};
type Msg =
	| { t: "add" }
	| { t: "remove"; values: string[] }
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
function listText(words: string[], listed: string[]): string {
	const shown = listed.map((w) => inlineCode(truncate(w, SHOWN_MAX)));
	const others = words.length - listed.length;
	if (others > 0) shown.push(`and ${others} more`);
	return `**${words.length} ${plural(words.length, "word")}:** ${shown.join(" · ")}`;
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
	return layout<Msg>([
		...areaHeader<Msg>(
			ctx.t,
			autobanArea,
			{ t: "settings" },
			"I ban anyone who joins with one of these words in their name. Upper or lower case doesn't matter, and a word matches anywhere in the name. My role must be above theirs.",
		),
		...(cantBan
			? [
					textBlock(
						raw(
							"⚠️ I don't have **Ban Members**, so I can't ban anyone yet. A server admin can give it to my role in Server Settings → Roles.",
						),
					),
				]
			: []),
		container<Msg>({}, [
			textBlock(
				raw(
					words.length
						? listText(words, listed)
						: "-# No words yet, so autoban is off. Words people put in spam accounts' names, like an invite link, go well here.",
				),
			),
			...(words.length
				? [
						row<Msg>(
							select({
								placeholder: "Remove words",
								max: listed.length,
								options: listed.map((w, i) => ({
									label: w.slice(0, MAX_SELECT_OPTION_TEXT),
									value: String(first + i),
								})),
								on: { t: "remove", values: [] },
							}),
						),
						...elementPageButtons<Msg>(
							page,
							pages,
							(n) => ({ t: "page", page: n - 1 }),
							`Words ${first + 1}–${first + listed.length} of ${words.length}`,
						),
					]
				: []),
		]),
		row<Msg>(
			button({
				label: "Add words",
				emoji: "➕",
				style: "primary",
				on: { t: "add" },
			}),
		),
		textBlock(
			raw(
				state.channel
					? `When I ban someone, I say so in <#${state.channel}>, with **Unban**.`
					: "-# I don't say who I ban anywhere yet. Choose a channel, like a channel for moderators, and I'll say who I banned there, with **Unban**.",
			),
		),
		row<Msg>(
			channelSelect({
				placeholder: "Channel where I say who I banned",
				channelTypes: [ChannelType.GuildText],
				min: 0,
				max: 1,
				defaults: state.channel ? [state.channel] : [],
				on: { t: "channel", values: [] },
			}),
		),
	]);
}

const form = modal<Msg>({
	title: "Add autoban words",
	keepDraft: false,
	items: [
		labelled({
			label: "Words, one per line",
			description:
				"A member with any of them in their name is banned when they join.",
			key: "words",
			input: textInput({
				style: "paragraph",
				maxLength: 2000,
				placeholder: "discord.gg\nfree nitro",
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
		return undefined;
	},
	render,
	async update(state, msg, ctx) {
		const guildId = ctx.guild.id;
		switch (msg.t) {
			case "settings":
				return { response: await openSettings(ctx) };
			case "page":
				return { state: { ...state, page: msg.page } };
			case "channel": {
				// the channel menu's value; none chosen: nowhere
				const channel = msg.values[0] as ChannelId | undefined;
				const refused = channel && cantPostIn(ctx, channel);
				if (refused) return { response: warning(refused + ".") };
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
					},
				};
			}
			case "add": {
				if (!ctx.input?.fields.has("words")) return { modal: form };
				const typed = ctx.input
					.text("words")
					.split("\n")
					.map((w) => w.trim())
					.filter((w) => w);
				return {
					state: {
						...state,
						words: await addAutobanWords(guildId, typed),
						page: 0,
					},
				};
			}
		}
	},
});

export const autobanCommand: Command = command({
	name: "autoban",
	docs: {
		path: "/help/administration/autoban",
		description:
			"Ban members who join with certain words in their name: the list of words, to add or remove some.",
		extendedDescription:
			"{Interpunct} needs Ban Members, and its highest role must be above the member's roles. It's also in {Command|settings}.",
		examples: [],
		noExamples: "The list is interactive.",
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

async function autobanSummary(ctx: GuildCtx): Promise<string> {
	const n = (await loadAutobanWords(ctx.guild.id)).length;
	return n ? `${n} ${plural(n, "word")}` : "Off";
}

/** Its part of /settings. */
export const autobanArea: SettingsArea = {
	id: "autoban",
	tag: "x",
	icon: "🚫",
	name: "Autoban",
	about: "Ban anyone who joins with certain words in their name.",
	order: 60,
	open: autobanPage,
	summary: autobanSummary,
	requires: { guild: true, runner: ["ban_members"] },
};
