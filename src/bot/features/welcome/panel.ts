// `/welcome` (or `ip!welcome`): a small private panel for the welcome and goodbye
// messages.
//
// The panel is two cards, one per message: its channel (or Off, or Not set up), the start
// of the text, and an Edit button; green when on, grey when off, orange when something
// keeps it from being posted. Edit opens a form with a channel picker and the text (several lines,
// prefilled with the current text, {Mention} and {Name} explained beside it). A message is
// on when it has both; without a channel or text it is off. Whatever the form has is
// saved, even unfinished or in a channel inter·punct can't post in yet: the panel shows
// what's missing under the message, and opens with it again later. Turn off keeps the
// channel and text, and Turn on posts it again. A text that can't be
// posted (a design code that doesn't read, or too long) is saved as it was typed too, with a
// warning, and the panel says what's wrong with it until it's fixed. Each card's Preview
// sends the message exactly as it is posted, only to the person pressing it, as the member.
//
// Apps → Edit message on a posted welcome or goodbye message opens the same
// form, and changes that message too (message-editor.ts).

import { openSettings } from "../settings";
import {
	areaHeader,
	type SettingsArea,
	ACCENT,
	button,
	cantPostIn,
	channelMention,
	command,
	type Command,
	container,
	designLayout,
	element,
	escapeNoPings,
	type GuildCtx,
	type InServer,
	joinText,
	layout,
	manageServer,
	type Plain,
	reply,
	type Response,
	row,
	section,
	textBlock,
	textWithMentions,
	fillMember,
	fitToPost,
	memberValues,
	type Text,
	userMarkdown,
	warning,
} from "../../framework";
import { setMemberMessagePaused, type Which } from "./storage";
import { pingUsers } from "../../../lib/allowed-mentions";

import {
	ICON,
	WHICH,
	canSwitch,
	form,
	isOn,
	loadSide,
	readForm,
	save,
	type Side,
	textProblem,
} from "./member-message";

type State = { welcome: Side; goodbye: Side };

export type WelcomeMsg =
	{ t: "edit" | "save" | "preview" | "switch"; w: Which } | { t: "settings" };

const TAG = {
	edit: "e",
	save: "s",
	preview: "p",
	switch: "o",
	settings: "a",
} as const;

/** The message as it would be posted, with the presser as the member. */
function filled(ctx: GuildCtx, message: string): string {
	return fillMember(
		message,
		memberValues({
			id: ctx.user.id,
			name: ctx.user.displayName ?? ctx.user.name,
		}),
	);
}

/** About how many characters of a message's first line a card shows. */
const GIST_LENGTH = 48;
/** What a mention counts for in GIST_LENGTH: about as wide as Discord shows one. */
const MENTION_LENGTH = 12;

/**
 * The start of the message's first line as it would be posted, with inter·punct as the
 * member: the server's own markdown, its marks dropped.
 */
function gist(ctx: GuildCtx, message: string): Text {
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
			return userMarkdown(out + " …");
		}
		out += mention ? part : escapeNoPings(part);
		length += size;
	}
	return userMarkdown(out + (message.includes("\n") ? " …" : ""));
}

/**
 * One message: a card with its status, the start of its text, Edit, what's wrong with its
 * text and what's missing.
 */
function card(ctx: GuildCtx, w: Which, s: Side) {
	const words = ctx.t.welcome.which[w];
	const panel = ctx.t.welcome.panel;
	const status =
		isOn(s) && s.channel
			? channelMention(s.channel)
			: s.paused && canSwitch(s)
				? panel.turnedOff
				: panel.notSetUp;
	const problem = notPosted(ctx, w, s);
	const broken = textProblem(ctx.t, s);
	const accent =
		problem || broken ? ACCENT.warning : isOn(s) ? ACCENT.on : ACCENT.off;
	const buttons = [
		// a message with a channel and text turns off and on here, keeping both
		...(canSwitch(s)
			? [
					button<WelcomeMsg>({
						label: s.paused ? panel.turnOn : panel.turnOff,
						style: s.paused ? "success" : "secondary",
						on: { t: "switch", w },
					}),
				]
			: []),
		// what can't be posted has nothing to preview
		...(s.message
			? [
					button<WelcomeMsg>({
						label: panel.preview,
						disabled: !!broken,
						on: { t: "preview", w },
					}),
				]
			: []),
	];
	return container<WelcomeMsg>({ accent }, [
		section<WelcomeMsg>(
			[
				panel.card(
					ICON[w],
					words.title,
					status,
					s.message
						? s.design
							? panel.designed(gist(ctx, s.message))
							: gist(ctx, s.message)
						: words.nothingPosted,
				),
			],
			button({ label: panel.edit, on: { t: "edit", w } }),
		),
		...(broken ? [textBlock(panel.textProblem(broken))] : []),
		...(problem ? [textBlock(panel.problem(problem))] : []),
		...(buttons.length ? [row<WelcomeMsg>(...buttons)] : []),
	]);
}

/**
 * Why the message isn't posted although it has a channel or a text, and how many members
 * it couldn't be posted for (events.ts), if any.
 */
function notPosted(ctx: GuildCtx, w: Which, s: Side): Text | undefined {
	const problem = missing(ctx, s);
	if (!s.missed || !isOn(s) || !s.channel) return problem;
	const { count, since, refused } = s.missed;
	const words = ctx.t.welcome.which[w];
	const seconds = Math.floor(since / 1000);
	const who =
		count === 1
			? words.missedOne(seconds)
			: words.missedMany(count, seconds);
	if (problem) return ctx.t.welcome.panel.problemAndMissed(problem, who);
	const channel = channelMention(s.channel);
	return refused
		? ctx.t.welcome.panel.refused(who, channel)
		: ctx.t.welcome.panel.canPostNow(who, channel);
}

/** Why the message isn't posted although it has a channel or a text, if it isn't. */
function missing(ctx: GuildCtx, s: Side): Text | undefined {
	if (s.channel) {
		const problem = cantPostIn(ctx, s.channel);
		if (problem) return problem;
		if (s.setterCantPost)
			return ctx.t.welcome.panel.setterCantPost(
				channelMention(s.channel),
			);
		return s.message ? undefined : ctx.t.welcome.panel.noMessage;
	}
	return s.message ? ctx.t.welcome.panel.noChannel : undefined;
}

const warn = (text: Text) => ({ response: warning(text) });

export const messagesPanel = element<State, WelcomeMsg, InServer>({
	kind: "MEMBERMSGS",
	home: (ctx) => sides(ctx),
	openedBy: { slash: "welcome", text: "welcome" },
	requires: manageServer,
	encode: (msg) =>
		msg.t === "settings" ? [TAG.settings] : [TAG[msg.t], msg.w],
	decode([tag, w]) {
		if (tag === TAG.settings) return { t: "settings" };
		const which = WHICH.find((x) => x === w);
		const t = (["edit", "save", "preview", "switch"] as const).find(
			(k) => TAG[k] === tag,
		);
		return which && t ? { t, w: which } : undefined;
	},
	render: (state, ctx) =>
		layout<WelcomeMsg>([
			...areaHeader<WelcomeMsg>(
				ctx.t,
				welcomeArea,
				{ t: "settings" },
				ctx.t.welcome.panel.about,
			),
			...WHICH.map((w) => card(ctx, w, state[w])),
		]),
	async update(state, msg, ctx) {
		if (msg.t === "settings") return { response: await openSettings(ctx) };
		const guildId = ctx.guild.id;
		const s = state[msg.w];
		switch (msg.t) {
			case "edit":
				return {
					modal: form(ctx.t, msg.w, s, {
						on: { t: "save", w: msg.w },
					}),
				};
			case "switch": {
				await setMemberMessagePaused(guildId, msg.w, !s.paused);
				return { state: await sides(ctx) };
			}
			case "save": {
				const read = readForm(ctx);
				await save(guildId, msg.w, read.side);
				// the form doesn't turn it off or on
				const side: Side = {
					...read.side,
					...(s.paused ? { paused: true } : {}),
				};
				const next = { ...state, [msg.w]: side };
				return read.notes.length
					? { state: next, ...warn(joinText(read.notes, "\n")) }
					: { state: next };
			}
			case "preview": {
				// what can't be posted has nothing to preview
				if (!s.message || textProblem(ctx.t, s)) return {};
				// exactly what a member would see (events.ts posts it, cut to fit), with the
				// presser as the member: only to them, and pinging no one
				const text = (t: string) =>
					textWithMentions(userMarkdown(t), pingUsers());
				return {
					response: reply(
						s.design
							? designLayout(s.design, (t) =>
									text(filled(ctx, t)),
								)
							: text(fitToPost(filled(ctx, s.message))),
						{ visibility: "private" },
					),
				};
			}
		}
	},
});

export const welcomeCommand: Command = command({
	name: "welcome",
	docs: {
		path: "/help/messages/setup",
		description: (t) => t.welcome.command.description,
		examples: [],
	},
	args: {},
	requires: manageServer,
	async run(ctx) {
		return messagesPanel.create(ctx, await sides(ctx), {
			visibility: "private",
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

async function welcomeSummary(ctx: GuildCtx): Promise<Plain> {
	const s = await sides(ctx);
	const area = ctx.t.welcome.area;
	const one = (w: Which) => {
		const title = ctx.t.welcome.which[w].title;
		const { channel } = s[w];
		return isOn(s[w]) && channel
			? area.on(
					title,
					channel,
					!!(
						missing(ctx, s[w]) ||
						s[w].missed ||
						textProblem(ctx.t, s[w])
					),
				)
			: area.off(title, !!s[w].paused && canSwitch(s[w]));
	};
	return area.both(one("welcome"), one("goodbye"));
}

/** Its part of /settings. */
export const welcomeArea: SettingsArea = {
	id: "welcome",
	tag: "w",
	icon: "👋",
	name: (t) => t.welcome.area.name,
	order: 10,
	open: welcomePage,
	summary: welcomeSummary,
};
