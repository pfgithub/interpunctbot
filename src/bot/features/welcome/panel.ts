// `/msgs setup` (or `ip!messages`): a small private panel for the welcome and goodbye
// messages.
//
// The panel is two lines, one per message: on or off, the channel, the start of the text,
// and an Edit button. Edit opens a form with a channel picker and the text (several lines,
// prefilled with the current text, {Mention} and {Name} explained beside it). A message is
// on when it has both; without a channel or text it is off. Whatever the form has is
// saved, even unfinished or in a channel inter·punct can't post in yet: the panel shows
// what's missing under the message, and opens with it again later. Preview sends the
// message exactly as it is posted, only to the person pressing it, as the member.
//
// Edit message (Apps → interpunct) on a posted welcome or goodbye message opens the same
// form, and changes that message too.

import { openSettings } from "../settings";
import { ChannelType } from "discord-api-types/v10";
import {
	type SettingsArea,
	ACCENT,
	button,
	cantPostIn,
	checkDesign,
	checkRequires,
	command,
	type Command,
	container,
	type Ctx,
	type Design,
	designCode,
	designGist,
	designHint,
	designLayout,
	element,
	escapeNoPings,
	type FetchedMessage,
	type GuildCtx,
	type InServer,
	labelled,
	layout,
	manageServer,
	MAX_MODAL_TEXT,
	modal,
	type Modal,
	modalText,
	openModal,
	raw,
	readBox,
	reply,
	type Response,
	route,
	row,
	section,
	selectInput,
	setterMentions,
	storedDesign,
	textBlock,
	textInput,
	textWithMentions,
	type View,
	presserCantPostIn,
	designTexts,
	fillMember,
	memberValues,
	tooLongToPost,
	warning,
	withoutUnsendable,
} from "../../framework";
import { globalConfig } from "../../../config";
import { loadMemberMessage, saveMemberMessage, type Which } from "./storage";
import { channelOf } from "./events";
import type { ChannelId, GuildId, MessageId } from "../../../lib/snowflake";
import { pingUsers, type AllowedMentions } from "../../../lib/allowed-mentions";

/** One message as the panel shows it. */
type Side = {
	channel: ChannelId | undefined;
	/** empty: off; with a design, its texts (for the summary and the pings) */
	message: string;
	/** a fancy message from the website */
	design?: Design;
	/** the mentions the message may ping, decided when it was last saved */
	mentions?: AllowedMentions;
};
type State = { welcome: Side; goodbye: Side };

/** A message is on when it has a channel and a message. */
const isOn = (s: Side): boolean => !!(s.channel && s.message);

type PanelPress =
	{ t: "edit" | "save" | "preview"; w: Which } | { t: "settings" };

const WHICH: Which[] = ["welcome", "goodbye"];

const TAG = { edit: "e", save: "s", preview: "p", settings: "a" } as const;

const WORDS = {
	welcome: {
		title: "Welcome",
		icon: "👋",
		when: "joins",
		member: "the new member",
		start: "Welcome {Mention}!",
	},
	goodbye: {
		title: "Goodbye",
		icon: "🚪",
		when: "leaves",
		member: "the member who left",
		start: "{Name} left the server.",
	},
} as const;

/** The message as it would be posted, with the presser as the member. */
function filled(ctx: GuildCtx, message: string): string {
	return fillMember(
		message,
		memberValues({
			id: ctx.user.id,
			name: ctx.user.displayName ?? ctx.user.name ?? "you",
		}),
	);
}

/** About how many characters of a message's first line a card shows. */
const GIST_LENGTH = 48;
/** What a mention counts for in GIST_LENGTH: about as wide as Discord shows one. */
const MENTION_LENGTH = 12;

/** The start of the message's first line as it would be posted, with inter·punct as the member. */
function gist(ctx: GuildCtx, message: string): string {
	const bot = ctx.guilds.botUserId;
	const line = fillMember(
		message
			.split("\n")[0]!
			// a heading's or a list's marks
			.replace(/^\s*(#{1,3}|-#|[-*]|\d+\.)\s+/, ""),
		{ mention: bot ? `<@${bot}>` : "@inter·punct", name: "inter·punct" },
	).trim();
	// about GIST_LENGTH characters, never cutting a mention in two
	let out = "";
	let length = 0;
	for (const piece of line.split(/(<[@#][!&]?\d+>)/)) {
		const mention = /^<[@#]/.test(piece);
		// markdown marks are dropped: it's one line of a summary
		const part = mention ? piece : piece.replace(/[*_~`|>#]/g, "");
		const size = mention ? MENTION_LENGTH : [...part].length;
		if (length + size > GIST_LENGTH) {
			out += mention
				? ""
				: [...part]
						.slice(0, GIST_LENGTH - length)
						.join("")
						.trimEnd();
			return out + " …";
		}
		out += mention ? part : escapeNoPings(part);
		length += size;
	}
	return out + (message.includes("\n") ? " …" : "");
}

/** One message: a card with its status, the start of its text, Edit, and what's missing. */
function card(ctx: GuildCtx, w: Which, s: Side) {
	const words = WORDS[w];
	const status = isOn(s) ? `<#${s.channel}>` : "Off";
	const problem = missing(ctx, s);
	const accent = problem ? ACCENT.warning : isOn(s) ? ACCENT.on : undefined;
	return container<PanelPress>(accent === undefined ? {} : { accent }, [
		section<PanelPress>(
			[
				raw(
					`${words.icon} ${words.title} · ${status}\n-# ${
						s.message
							? (s.design ? "✨ " : "") + gist(ctx, s.message)
							: `Nothing is posted when someone ${words.when}.`
					}`,
				),
			],
			button({ label: "Edit", on: { t: "edit", w } }),
		),
		...(problem ? [textBlock(raw(`⚠️ ${problem}`))] : []),
	]);
}

/** Why the message isn't posted although it has a channel or a text, if it isn't. */
function missing(ctx: GuildCtx, s: Side): string | undefined {
	if (s.channel) {
		const problem = cantPostIn(ctx, s.channel);
		if (problem) return problem;
		return s.message ? undefined : "No message: write one to turn it on";
	}
	return s.message ? "No channel: choose one to turn it on" : undefined;
}

async function save(guildId: GuildId, w: Which, s: Side): Promise<void> {
	await saveMemberMessage(
		guildId,
		w,
		s.channel || s.message
			? {
					message: s.message,
					...(s.channel ? { channel: s.channel } : {}),
					...(s.mentions ? { mentions: s.mentions } : {}),
					...(s.design ? { design: s.design } : {}),
				}
			: undefined,
	);
}

const warn = (text: string) => ({ response: warning(text) });

export const messagesPanel = element<State, PanelPress, InServer>({
	kind: "MEMBERMSGS",
	home: (ctx) => sides(ctx),
	openedBy: { slash: "msgs setup" },
	requires: manageServer,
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
		layout<PanelPress>([
			row<PanelPress>(
				button({ label: "‹ All settings", on: { t: "settings" } }),
			),
			...WHICH.map((w) => card(ctx, w, state[w])),
			row<PanelPress>(
				...WHICH.map((w) =>
					button<PanelPress>({
						label: `Preview ${w}`,
						disabled: !state[w].message,
						on: { t: "preview", w },
					}),
				),
			),
		]),
	async update(state, msg, ctx) {
		if (msg.t === "settings") return { response: await openSettings(ctx) };
		const guildId = ctx.guild.id;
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
					textWithMentions(filled(ctx, t), pingUsers());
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

/** The welcome or goodbye form; its submit goes to the panel or to Edit message's route. */
function form(
	w: Which,
	s: Side,
	target: { on: PanelPress } | { customId: string },
) {
	const words = WORDS[w];
	const code = s.design ? designCode(s.design) : undefined;
	return modal<PanelPress>({
		title: `${words.title} message`,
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
					maxLength: MAX_MODAL_TEXT,
				}),
			}),
			modalText(
				raw(
					`-# \`{Mention}\` mentions ${words.member}${w === "welcome" ? " (it pings only them)" : ""} and \`{Name}\` is their name. Markdown and several lines work. For a mention or a custom emoji: send it in any channel, **Copy Text** from its menu, and paste it here.`,
				),
			),
			modalText(raw(designHint(s.message || words.start, s.design))),
		],
		...target,
	});
}

/** What the form says: the message to save, or why it can't be. */
function readForm(
	ctx: Ctx,
): { side: Side; note?: string } | { problem: string } {
	// the channel menu's value; none chosen: the message is off
	const channel = ctx.input?.channels("channel")[0];
	const notYours = channel && presserCantPostIn(ctx, channel);
	if (notYours) return { problem: notYours + "." };
	let note: string | undefined;
	const strip = (t: string) => {
		const vetted = withoutUnsendable(ctx, t, "all");
		if (vetted.removed)
			note =
				"Other mentions were removed: only someone with **Mention Everyone** can put @everyone, @here, members or roles in it.";
		return vetted.text;
	};
	// a design of pictures only still counts as written
	const box = readBox(ctx.input?.text("message") ?? "", strip);
	if ("problem" in box) return { problem: box.problem };
	const { text: message, design } = box;
	// a plain message is a message's content (a design's texts have more room)
	const tooLong = design ? undefined : tooLongToPost(message);
	if (tooLong) return { problem: tooLong };
	// saved as it is: what's missing shows in the panel
	const side: Side = {
		channel,
		message,
		...(design ? { design } : {}),
		...(message ? { mentions: setterMentions(ctx, message) } : {}),
	};
	return note ? { side, note } : { side };
}

async function loadSide(ctx: Ctx, guildId: GuildId, w: Which): Promise<Side> {
	const m = await loadMemberMessage(guildId, w);
	if (!m) return { channel: undefined, message: "" };
	const design = storedDesign(m.design);
	return {
		channel: channelOf(m, ctx.guilds, guildId),
		message: m.message,
		...(m.mentions ? { mentions: m.mentions } : {}),
		...(design ? { design } : {}),
	};
}

export const messagesCommand: Command = command({
	name: "messages",
	slash: { name: "msgs setup" },
	docs: {
		path: "/help/messages/setup",
		description:
			"Set up the welcome and goodbye messages: a panel with a form for each and a preview.",
		examples: [],
		noExamples: "The panel is interactive: see the guide above.",
	},
	args: {},
	requires: manageServer,
	async run(ctx) {
		return messagesPanel.create(ctx, await sides(ctx), {
			visibility: "private",
		});
	},
});

// ---------------------------------------------------------------- Edit message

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
function postedText(m: FetchedMessage): string | undefined {
	if (!m.layout) return m.content;
	const d = checkDesign(m.layout);
	return typeof d === "string" ? undefined : designGist(d);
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
	const text = postedText(m);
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
		form(posted.w, posted.side, {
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
		if ("problem" in read)
			return reply(raw(read.problem), {
				visibility: "private",
				tone: "warning",
			});
		const m = await ctx.discord.fetchMessage(channelId, messageId);
		// matched against the setting before this change
		const posted = m && (await postedMemberMessage(ctx, guildId, m));
		await save(guildId, w, read.side);
		const s = read.side;
		const words = WORDS[w];
		const on = isOn(s);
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
			const text = (t: string) => textWithMentions(fill(t), pingUsers());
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
			? `Saved: the ${w} message is posted in <#${s.channel}> when someone ${words.when}.${redone ? " I changed this one too." : posted ? " I left this one as it was: it doesn't show who it was for." : ""}`
			: `Saved: the ${w} message is off (it has no ${s.channel ? "text" : "channel"}).`;
		return reply(raw(read.note ? `${said}\n${read.note}` : said), {
			visibility: "private",
			tone: on ? "success" : "warning",
		});
	},
});

async function sides(ctx: GuildCtx): Promise<State> {
	return {
		welcome: await loadSide(ctx, ctx.guild.id, "welcome"),
		goodbye: await loadSide(ctx, ctx.guild.id, "goodbye"),
	};
}

/** /settings: the welcome and goodbye page, in place of the pressed message. */
async function welcomePage(ctx: GuildCtx): Promise<Response> {
	return messagesPanel.swapIn(ctx, await sides(ctx));
}

async function welcomeSummary(ctx: GuildCtx): Promise<string> {
	const s = await sides(ctx);
	const one = (w: Which) =>
		`${WORDS[w].title}: ${isOn(s[w]) ? `<#${s[w].channel}>` : "off"}`;
	return `${one("welcome")} · ${one("goodbye")}`;
}

/** Its part of /settings. */
export const welcomeArea: SettingsArea = {
	id: "welcome",
	tag: "w",
	icon: "👋",
	name: "Welcome and goodbye",
	about: "Messages when someone joins or leaves.",
	order: 10,
	open: welcomePage,
	summary: welcomeSummary,
};
