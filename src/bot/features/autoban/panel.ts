// The /settings page for autoban (and `/autoban`): the words that get a member banned when
// they join with one in their name, a menu to remove some, and Add words (a form, one word
// per line). Says when the bot can't ban, so the list doesn't look like it works when it
// doesn't. The old `autoban add`, `autoban list` and `autoban clear` say where they went.

import { PermissionFlagsBits as P } from "discord-api-types/v10";
import { backToSettings } from "../settings/back";
import { callMarkdown, moved, type MovedTo } from "../channels/removed";
import {
	button,
	command,
	container,
	element,
	escapeNoPings,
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
} from "../../framework";
import { addAutobanWords, autobanWords, setAutobanWords } from "./storage";

type State = { words: string[] };
type Msg = { t: "add" } | { t: "remove"; values: string[] } | { t: "settings" };

const requires: InServer = {
	guild: true,
	runner: ["manage_server", "ban_members"],
};

/** A select holds at most 25 options. */
const MENU_MAX = 25;

const code = (s: string) => "`" + escapeNoPings(s).replace(/`/g, "ˋ") + "`";

/** Whether the bot has Ban Members on the server (undefined: it can't tell). */
function botCanBan(ctx: GuildCtx): boolean | undefined {
	const guildId = ctx.guild.id;
	const roles = ctx.guilds.botRoles(guildId);
	const botId = ctx.guilds.botUserId;
	const perms =
		roles && botId
			? ctx.guilds.guildPermissions(guildId, botId, roles)
			: undefined;
	return perms === undefined ? undefined : (perms & P.BanMembers) !== 0n;
}

function render(state: State, ctx: GuildCtx) {
	const { words } = state;
	const cantBan = words.length > 0 && botCanBan(ctx) === false;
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
						? `**${words.length} word${words.length === 1 ? "" : "s"}:** ${words.map(code).join(" · ")}`
						: "-# No words yet, so autoban is off. Words people put in spam accounts' names, like an invite link, go well here.",
				),
			),
			...(words.length
				? [
						row<Msg>(
							select({
								placeholder: "Remove words",
								max: Math.min(words.length, MENU_MAX),
								options: words
									.slice(0, MENU_MAX)
									.map((w, i) => ({
										label: w.slice(0, 100),
										value: String(i),
									})),
								on: { t: "remove", values: [] },
							}),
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
	openedBy: { slash: "autoban", text: "autoban" },
	requires,
	encode: (msg) => [msg.t[0]!],
	decode([tag, ...values]) {
		if (tag === "a") return { t: "add" };
		if (tag === "r") return { t: "remove", values };
		if (tag === "s") return { t: "settings" };
		return undefined;
	},
	render,
	async update(state, msg, ctx) {
		const guildId = ctx.guild.id;
		switch (msg.t) {
			case "settings":
				return { response: await backToSettings(ctx) };
			case "remove": {
				// the words as this message listed them, removed by what they say
				const gone = new Set(
					msg.values.flatMap((v) => {
						const w = state.words[Number(v)];
						return w === undefined ? [] : [w];
					}),
				);
				const words = (await autobanWords(guildId)).filter(
					(w) => !gone.has(w),
				);
				await setAutobanWords(guildId, words);
				return { state: { words } };
			}
			case "add": {
				if (!ctx.input?.fields.has("words")) return { modal: form };
				const typed = ctx.input
					.text("words")
					.split("\n")
					.map((w) => w.trim())
					.filter((w) => w);
				const all = await autobanWords(guildId);
				const added = [...new Set(typed)].filter(
					(w) => !all.includes(w),
				);
				return {
					state: { words: await addAutobanWords(guildId, added) },
				};
			}
		}
	},
});

export const autobanCommand: Command = command({
	name: "autoban",
	docs: {
		path: "/help/administration/autoban",
		usage: "autoban",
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
		return autobanPanel.create(
			ctx,
			{ words: await autobanWords(ctx.guild.id) },
			{ visibility: "private" },
		);
	},
});

const NOW: MovedTo = async (ctx) =>
	`Autoban words are in one place now: ${await callMarkdown(ctx, autobanCommand)} lists them, adds some and removes some.`;

export const movedCommands: Command[] = [
	"autoban add",
	"autoban list",
	"autoban clear",
].map((name) => moved(name, NOW));

/** /settings: the page, in place of the pressed message. */
export async function autobanPage(ctx: GuildCtx): Promise<Response> {
	return autobanPanel.swapIn(ctx, {
		words: await autobanWords(ctx.guild.id),
	});
}

export async function autobanSummary(ctx: GuildCtx): Promise<string> {
	const n = (await autobanWords(ctx.guild.id)).length;
	return n ? `${n} word${n === 1 ? "" : "s"}` : "Off";
}
