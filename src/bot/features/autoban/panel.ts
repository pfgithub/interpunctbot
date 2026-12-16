// `/autoban` (or `ip!autoban`, and the /settings page): the words that get a member banned
// when they join with one in their name, a menu to remove some, and Add words (a form, one
// word per line). Says when the bot can't ban, so the list doesn't look like it works when
// it doesn't. The old `autoban add`, `autoban list` and `autoban clear` say where to go.

import { openSettings } from "../settings";
import {
	type SettingsArea,
	button,
	code,
	command,
	container,
	element,
	labelled,
	layout,
	modal,
	moved,
	raw,
	row,
	select,
	textBlock,
	textInput,
	type Command,
	type GuildCtx,
	type InServer,
	type MovedTo,
	type Response,
	MAX_SELECT_OPTIONS,
	callOf,
	markup,
} from "../../framework";
import {
	addAutobanWords,
	loadAutobanWords,
	removeAutobanWords,
} from "./storage";
import { botCanBan } from "./join";
import { plural } from "../../../lib/text";

/** `page`: which 25 words the Remove words menu lists (unset: the first). */
type State = { words: string[]; page?: number };

const loadState = async (guildId: string): Promise<State> => ({
	words: await loadAutobanWords(guildId),
});
type Msg =
	| { t: "add" }
	| { t: "remove"; values: string[] }
	| { t: "page"; page: number }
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
	const shown = listed.map(
		(w) =>
			code(w.length > SHOWN_MAX ? w.slice(0, SHOWN_MAX - 1) + "…" : w)
				.markdown,
	);
	const others = words.length - listed.length;
	if (others > 0) shown.push(`and ${others} more`);
	return `**${words.length} ${plural(words.length, "word")}:** ${shown.join(" · ")}`;
}

function render(state: State, ctx: GuildCtx) {
	const { words } = state;
	const pages = Math.max(1, Math.ceil(words.length / MAX_SELECT_OPTIONS));
	const page = Math.min(state.page ?? 0, pages - 1);
	const first = page * MAX_SELECT_OPTIONS;
	const listed = words.slice(first, first + MAX_SELECT_OPTIONS);
	const cantBan =
		words.length > 0 && botCanBan(ctx.guilds, ctx.guild.id) === false;
	return layout<Msg>([
		row<Msg>(button({ label: "‹ All settings", on: { t: "settings" } })),
		textBlock(
			raw(
				"## 🚫 Autoban\n-# I ban anyone who joins with one of these words in their name. Upper or lower case doesn't matter, and a word matches anywhere in the name. My role must be above theirs.",
			),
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
									label: w.slice(0, 100),
									value: String(first + i),
								})),
								on: { t: "remove", values: [] },
							}),
						),
						...(pages > 1
							? [
									row<Msg>(
										button({
											label: "Previous",
											emoji: "◀️",
											disabled: page === 0,
											on: { t: "page", page: page - 1 },
										}),
										button({
											label: `Words ${first + 1}–${first + listed.length} of ${words.length}`,
											disabled: true,
											on: { t: "page", page },
										}),
										button({
											label: "Next",
											emoji: "▶️",
											disabled: page === pages - 1,
											on: { t: "page", page: page + 1 },
										}),
									),
								]
							: []),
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
						words: await removeAutobanWords(guildId, gone),
						page: state.page,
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
					state: { words: await addAutobanWords(guildId, typed) },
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

const IN_THE_PANEL: MovedTo = async (ctx) =>
	markup`Autoban words are in one place now: ${await callOf(ctx, autobanCommand)} lists them, adds some and removes some.`;

export const movedCommands: Command[] = [
	"autoban add",
	"autoban list",
	"autoban clear",
].map((name) => moved(name, IN_THE_PANEL));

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
