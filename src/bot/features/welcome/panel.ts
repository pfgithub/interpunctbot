// UX PROPOSAL (branch only, for the owner's review in the demo): `ip!messages` and
// `/msgs setup` open a small private panel for the welcome and goodbye messages, instead
// of four set/remove commands that take the channel and the whole message as arguments.
//
// The panel is two lines, one per message: on or off, the channel, the start of the text,
// and an Edit button. Edit opens a form with a channel picker and the text (several lines,
// prefilled with the current text, {Mention} and {Name} explained beside it). A message is
// on when it has both; without a channel or text it is off. Whatever the form has is
// saved, even unfinished or in a channel inter·punct can't post in yet: the panel shows
// what's missing under the message, and opens with it again later. Preview sends the
// message exactly as it is posted, only to the person pressing it, as the member.
//
// It replaces the old commands (`messages set welcome` and the rest: commands.ts says so
// when one is typed). Not done in the proposal: tests.

import { openSettings } from "../settings/home";
import { stripMentions } from "../../../lib/text";
import { ChannelType, PermissionFlagsBits as P } from "discord-api-types/v10";
import {
	button,
	checkDesign,
	command,
	container,
	designCode,
	designGist,
	designLayout,
	editorMarkdown,
	element,
	escapeNoPings,
	hasMentionEveryone,
	isDesignCode,
	labelled,
	layout,
	mapDesignTexts,
	modal,
	modalText,
	openModal,
	raw,
	readDesignCode,
	reply,
	route,
	row,
	section,
	selectInput,
	setterMentions,
	starterDesign,
	textBlock,
	textInput,
	textWithMentions,
	type Command,
	type Ctx,
	type Design,
	type FetchedMessage,
	type Modal,
	type Response,
	type View,
} from "../../framework";
import { checkRequires } from "../../framework/requires";
import { globalConfig } from "../../../config";
import { memberMessage, setMemberMessage, type Which } from "./storage";

type Side = {
	channel: string | undefined;
	/** empty: off; with a design, its texts (for the summary and the pings) */
	message: string;
	/** a fancy message from the website (UX proposal) */
	design?: Design;
	/** the mentions the message may ping, decided when it was last saved */
	mentions?: ReturnType<typeof setterMentions>;
};
type State = { welcome: Side; goodbye: Side };

type Msg = { t: "edit" | "save" | "preview"; w: Which } | { t: "settings" };

const WHICH: Which[] = ["welcome", "goodbye"];
const TAG = { edit: "e", save: "s", preview: "p", settings: "a" } as const;

const WORDS = {
	welcome: {
		Name: "Welcome",
		icon: "👋",
		when: "joins",
		member: "the new member",
		start: "Welcome {Mention}!",
	},
	goodbye: {
		Name: "Goodbye",
		icon: "🚪",
		when: "leaves",
		member: "the member who left",
		start: "{Name} left the server.",
	},
} as const;

/** Why the bot can't post in `channelId`, or undefined. */
function cantPost(ctx: Ctx, channelId: string): string | undefined {
	const c = ctx.guilds.channel(channelId);
	if (!c || c.guildId !== ctx.guild?.id) return "that channel is gone";
	if (c.type !== (ChannelType.GuildText as number))
		return `<#${channelId}> isn't a text channel`;
	const perms = ctx.guilds.botPermissionsFor(channelId);
	if (perms !== undefined && (perms & P.SendMessages) === 0n)
		return `I can't send messages in <#${channelId}>`;
	return undefined;
}

/** The message as it would be posted, with the presser as the member. */
function filled(ctx: Ctx, message: string): string {
	const name = ctx.user.displayName ?? ctx.user.name ?? "you";
	return message
		.split("{Mention}")
		.map((part) => part.split("{Name}").join(escapeNoPings(name)))
		.join(`<@${ctx.user.id}>`);
}

/** The start of the message's first line as it would be posted, with inter·punct as the member. */
function gist(ctx: Ctx, message: string): string {
	const bot = ctx.guilds.botUserId;
	const line = message
		.split("\n")[0]!
		// a heading's or a list's marks
		.replace(/^\s*(#{1,3}|-#|[-*]|\d+\.)\s+/, "")
		.split("{Name}")
		.join("inter·punct")
		.split("{Mention}")
		.join(bot ? `<@${bot}>` : "@inter·punct")
		.trim();
	// about 48 characters, never cutting a mention in two
	let out = "";
	let length = 0;
	for (const piece of line.split(/(<[@#][!&]?\d+>)/)) {
		const mention = /^<[@#]/.test(piece);
		// markdown marks are dropped: it's one line of a summary
		const part = mention ? piece : piece.replace(/[*_~`|>#]/g, "");
		const size = mention ? 12 : [...part].length;
		if (length + size > 48) {
			out += mention
				? ""
				: [...part]
						.slice(0, 48 - length)
						.join("")
						.trimEnd();
			return out + " …";
		}
		out += mention ? part : escapeNoPings(part);
		length += size;
	}
	return out + (message.includes("\n") ? " …" : "");
}

/** A card's accent: green when the message is on, orange when something is missing. */
const WARNING = 0xc46800;
const ON = 0x23a55a;

/** One message: a card with its status, the start of its text, Edit, and what's missing. */
function card(ctx: Ctx, w: Which, s: Side) {
	const words = WORDS[w];
	const problem = s.channel ? cantPost(ctx, s.channel) : undefined;
	const status = s.message && s.channel ? `<#${s.channel}>` : "Off";
	const bot = ctx.guilds.botUserId
		? `<@${ctx.guilds.botUserId}>`
		: "inter·punct";
	const warning = problem
		? `⚠️ ${problem}: give ${bot} **Send Messages** there, or choose another channel`
		: s.message && !s.channel
			? "⚠️ No channel: choose one to turn it on"
			: s.channel && !s.message
				? "⚠️ No message: write one to turn it on"
				: undefined;
	const accent = warning ? WARNING : s.message && s.channel ? ON : undefined;
	return container<Msg>(accent === undefined ? {} : { accent }, [
		section<Msg>(
			[
				raw(
					`${words.icon} ${words.Name} · ${status}\n-# ${
						s.message
							? (s.design ? "✨ " : "") + gist(ctx, s.message)
							: `Nothing is posted when someone ${words.when}.`
					}`,
				),
			],
			button({ label: "Edit", on: { t: "edit", w } }),
		),
		...(warning ? [textBlock(raw(warning))] : []),
	]);
}

async function save(guildId: string, w: Which, s: Side): Promise<void> {
	await setMemberMessage(
		guildId,
		w,
		s.channel && s.message
			? {
					action: "message",
					message: s.message,
					channel: s.channel,
					...(s.mentions ? { mentions: s.mentions } : {}),
					...(s.design ? { design: s.design } : {}),
				}
			: s.channel || s.message
				? {
						action: "none",
						kept: {
							message: s.message,
							...(s.channel ? { channel: s.channel } : {}),
							...(s.mentions ? { mentions: s.mentions } : {}),
							...(s.design ? { design: s.design } : {}),
						},
					}
				: { action: "none" },
	);
}

const warn = (text: string) => ({
	response: reply(raw(text), { visibility: "private", tone: "warning" }),
});

export const messagesPanel = element<State, Msg>({
	kind: "MEMBERMSGS",
	requires: { guild: true, runner: ["manage_bot"] },
	encode: (msg) =>
		msg.t === "settings" ? [TAG.settings] : [TAG[msg.t], msg.w],
	decode([tag, w]) {
		if (tag === TAG.settings) return { t: "settings" };
		const which = WHICH.find((x) => x === w);
		const t = (["edit", "save", "preview"] as const).find(
			(k) => TAG[k] === tag,
		);
		return which && t ? { t, w: which } : undefined;
	},
	render: (state, ctx) =>
		layout<Msg>([
			row<Msg>(
				button({ label: "‹ All settings", on: { t: "settings" } }),
			),
			...WHICH.map((w) => card(ctx, w, state[w])),
			row<Msg>(
				...WHICH.map((w) =>
					button<Msg>({
						label: `Preview ${w}`,
						disabled: !state[w].message,
						on: { t: "preview", w },
					}),
				),
			),
		]),
	async update(state, msg, ctx) {
		if (msg.t === "settings") return { response: await openSettings(ctx) };
		const guildId = ctx.guild!.id;
		const s = state[msg.w];
		switch (msg.t) {
			case "edit":
				return {
					modal: form(msg.w, s, { on: { t: "save", w: msg.w } }),
				};
			case "save": {
				const read = readForm(ctx);
				if ("problem" in read) return warn(read.problem);
				await save(guildId, msg.w, read.side);
				const next = { ...state, [msg.w]: read.side };
				return read.note
					? { state: next, ...warn(read.note) }
					: { state: next };
			}
			case "preview": {
				if (!s.message) return {};
				// exactly what a member would see (events.ts posts it), with the presser as
				// the member: only to them, and pinging no one
				const text = (t: string) =>
					textWithMentions(filled(ctx, t), NO_PINGS);
				return {
					response: reply(
						s.design
							? designLayout(s.design, text)
							: text(s.message),
						{ visibility: "private" },
					),
				};
			}
		}
	},
});

const NO_PINGS = { parse: [], users: [], roles: [] };

/** The welcome or goodbye form; its submit goes to the panel or to Edit message's route. */
function form(w: Which, s: Side, target: { on: Msg } | { customId: string }) {
	const words = WORDS[w];
	const code = s.design ? designCode(s.design) : undefined;
	return modal<Msg>({
		title: `${words.Name} message`,
		// whatever is submitted is saved: nothing to keep editing
		keepDraft: false,
		items: [
			labelled({
				label: "Channel",
				description: "None: the message is off.",
				key: "channel",
				input: selectInput({
					type: "channelSelect",
					channelTypes: [ChannelType.GuildText],
					defaults: s.channel ? [s.channel] : [],
					required: false,
				}),
			}),
			labelled({
				label: "Message",
				description:
					"Text, or a design code from the website. Empty: off.",
				key: "message",
				input: textInput({
					style: "paragraph",
					value: code ?? (s.message || words.start),
					required: false,
					maxLength: 4000,
				}),
			}),
			modalText(
				raw(
					`-# \`{Mention}\` mentions ${words.member}${w === "welcome" ? " (it pings only them)" : ""} and \`{Name}\` is their name. Markdown and several lines work. For a mention or a custom emoji: send it in any channel, **Copy Text** from its menu, and paste it here.`,
				),
			),
			modalText(
				raw(
					`-# To make a fancy design (boxes, pictures, link buttons): ${editorMarkdown(
						"open it in the editor on the website",
						s.design ?? starterDesign(s.message || words.start),
					)}, press **Copy design code**, and paste the code in the box above. For a picture: post it in any channel, then right-click its message → **Apps** → **interpunct** → **Use picture**.`,
				),
			),
		],
		...target,
	});
}

/** What the form says: the message to save, or why it can't be. */
function readForm(
	ctx: Ctx,
): { side: Side; note?: string } | { problem: string } {
	// no channel chosen: the message is off
	const channel = ctx.input?.chosen("channel")[0];
	const typed = (ctx.input?.text("message") ?? "").trim();
	let design: Design | undefined;
	if (isDesignCode(typed)) {
		const read = readDesignCode(typed);
		if (typeof read === "string") return { problem: read };
		design = read;
	}
	let note: string | undefined;
	const mayMention = hasMentionEveryone(ctx);
	const strip = (t: string) => {
		if (mayMention) return t;
		const stripped = stripMentions(t);
		if (stripped !== t)
			note =
				"Other mentions were removed: only someone with **Mention Everyone** can put @everyone, @here, members or roles in it.";
		return stripped;
	};
	if (design) design = mapDesignTexts(design, strip);
	// a design of pictures only still counts as written
	const message = design
		? designGist(design).trim() || "🖼️"
		: strip(typed).trim();
	// saved as it is: what's missing shows in the panel
	const side: Side = {
		channel,
		message,
		...(design ? { design } : {}),
		...(message ? { mentions: setterMentions(ctx, message) } : {}),
	};
	return note ? { side, note } : { side };
}

async function loadSide(guildId: string, w: Which): Promise<Side> {
	const e = await memberMessage(guildId, w);
	if (!e) return { channel: undefined, message: "" };
	const designOf = (json: unknown[] | undefined) => {
		const d = json ? checkDesign(json) : undefined;
		return d && typeof d !== "string" ? { design: d } : {};
	};
	if (e.action === "none")
		return {
			channel: e.kept?.channel,
			message: e.kept?.message ?? "",
			...(e.kept?.mentions ? { mentions: e.kept.mentions } : {}),
			...designOf(e.kept?.design),
		};
	return {
		// an old config's "{SystemMessagesChannel}" shows as no channel chosen yet
		channel: e.channel.startsWith("{") ? undefined : e.channel,
		message: e.message,
		...(e.mentions ? { mentions: e.mentions } : {}),
		...designOf(e.design),
	};
}
export const panelCommand: Command = command({
	name: "messages",
	slash: { name: "msgs setup" },
	docs: {
		path: "/help/messages/setup",
		usage: "messages",
		description:
			"Set up the welcome and goodbye messages: a panel with a form for each and a preview.",
		examples: [],
		noExamples: "The panel is interactive: see the guide above.",
	},
	args: {},
	requires: { guild: true, runner: ["manage_bot"] },
	async run(ctx) {
		const guildId = ctx.guild!.id;
		return messagesPanel.create(
			ctx,
			{
				welcome: await loadSide(guildId, "welcome"),
				goodbye: await loadSide(guildId, "goodbye"),
			},
			{ visibility: "private" },
		);
	},
});

// ---------------------------------------------------------------- Edit message

/** `template` as a pattern: {Mention} and {Name} are what it was filled with. */
function templatePattern(template: string): RegExp {
	const seen = new Set<string>();
	const source = template
		.split(/(\{Mention\}|\{Name\})/)
		.map((part) => {
			if (part !== "{Mention}" && part !== "{Name}")
				return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
			const name = part === "{Mention}" ? "mention" : "name";
			if (seen.has(name)) return `\\k<${name}>`;
			seen.add(name);
			return part === "{Mention}"
				? "(?<mention><@!?\\d+>)"
				: "(?<name>[^]*?)";
		})
		.join("");
	return new RegExp(`^${source}$`);
}

/** The text a posted message shows: a layout's texts one per line, else its content. */
function postedText(m: FetchedMessage): string | undefined {
	if (!m.layout) return m.content;
	const d = checkDesign(m.layout);
	return typeof d === "string" ? undefined : designGist(d);
}

type Posted = {
	w: Which;
	side: Side;
	/** what {Mention} and {Name} were in it */
	mention: string;
	name: string;
};

/** If `m` is the welcome or goodbye message as it was posted: which one, and for whom. */
async function postedMemberMessage(
	guildId: string,
	m: FetchedMessage,
): Promise<Posted | undefined> {
	const text = postedText(m);
	if (text === undefined) return undefined;
	for (const w of WHICH) {
		const side = await loadSide(guildId, w);
		if (!side.message || side.channel !== m.channelId) continue;
		const found = templatePattern(
			side.design ? designGist(side.design) : side.message,
		).exec(text);
		if (found)
			return {
				w,
				side,
				mention: found.groups?.mention ?? "",
				name: found.groups?.name ?? "",
			};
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
	const denied = await checkRequires(
		{ guild: true, runner: ["manage_bot"] },
		ctx,
		{ ownerIds: globalConfig.owners },
	);
	if (denied) return undefined;
	const posted = await postedMemberMessage(ctx.guild.id, m);
	if (!posted) return undefined;
	// a route's form: its custom_id is set, so no `on` is left to resolve
	return openModal(
		form(posted.w, posted.side, {
			customId: memberMessageEditRoute.id(posted.w, m.channelId, m.id),
		}) as Modal,
	);
}

/** The form from Edit message: saves the setting, then shows the opened message anew. */
export const memberMessageEditRoute = route({
	prefix: "MEMBERMSGEDIT",
	requires: { guild: true, runner: ["manage_bot"] },
	parse: ([w = "", channelId = "", messageId = ""]) => {
		const which = WHICH.find((x) => x === w);
		return which ? { w: which, channelId, messageId } : undefined;
	},
	async handle(ctx, { w, channelId, messageId }): Promise<Response> {
		const guildId = ctx.guild!.id;
		const read = readForm(ctx);
		if ("problem" in read)
			return reply(raw(read.problem), {
				visibility: "private",
				tone: "warning",
			});
		const m = await ctx.discord.fetchMessage(channelId, messageId);
		// matched against the setting before this change
		const posted = m && (await postedMemberMessage(guildId, m));
		await save(guildId, w, read.side);
		const s = read.side;
		const words = WORDS[w];
		const on = !!(s.channel && s.message);
		let redone = false;
		if (m && posted && on) {
			const fill = (t: string) =>
				t
					.split("{Mention}")
					.map((part) => part.split("{Name}").join(posted.name))
					.join(posted.mention);
			const text = (t: string) => textWithMentions(fill(t), NO_PINGS);
			const view: View = s.design
				? designLayout(s.design, text)
				: m.layout
					? // a fancy message can't go back to plain: its text in a layout
						layout([textBlock(text(s.message))])
					: { text: text(s.message) };
			await ctx.discord.edit(m.channelId, m.id, view);
			redone = true;
		}
		const said = on
			? `Saved: the ${w} message is posted in <#${s.channel}> when someone ${words.when}.${redone ? " I changed this one too." : ""}`
			: `Saved: the ${w} message is off (it has no ${s.channel ? "text" : "channel"}).`;
		return reply(raw(read.note ? `${said}\n${read.note}` : said), {
			visibility: "private",
			tone: on ? "success" : "warning",
		});
	},
});

/**
 * The welcome and goodbye messages as designs, for starting one in the editor (Use
 * picture): their design, or their text in a box (the starting text if they have none),
 * as the form's editor link opens them.
 */
export async function memberDesigns(
	guildId: string,
): Promise<{ w: Which; design: Design }[]> {
	const state = await sides(guildId);
	return WHICH.map((w) => ({
		w,
		design:
			state[w].design ??
			starterDesign(state[w].message || WORDS[w].start),
	}));
}

async function sides(guildId: string): Promise<State> {
	return {
		welcome: await loadSide(guildId, "welcome"),
		goodbye: await loadSide(guildId, "goodbye"),
	};
}

/** /settings: the welcome and goodbye page, in place of the pressed message. */
export async function welcomePage(ctx: Ctx): Promise<Response> {
	return messagesPanel.swapIn(ctx, await sides(ctx.guild!.id));
}

export async function welcomeSummary(ctx: Ctx): Promise<string> {
	const s = await sides(ctx.guild!.id);
	const one = (w: Which) =>
		`${WORDS[w].Name}: ${s[w].channel && s[w].message ? `<#${s[w].channel}>` : "off"}`;
	return `${one("welcome")} · ${one("goodbye")}`;
}
