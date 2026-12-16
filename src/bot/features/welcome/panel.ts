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
// form, and changes that message too (message-editor.ts).

import { openSettings } from "../settings";
import {
	settingsBackRow,
	type SettingsArea,
	ACCENT,
	button,
	cantPostIn,
	command,
	type Command,
	container,
	designLayout,
	element,
	escapeNoPings,
	type GuildCtx,
	type InServer,
	layout,
	manageServer,
	raw,
	reply,
	type Response,
	row,
	section,
	textBlock,
	textWithMentions,
	fillMember,
	memberValues,
	warning,
} from "../../framework";
import { type Which } from "./storage";
import { pingUsers } from "../../../lib/allowed-mentions";

import {
	WHICH,
	WORDS,
	form,
	isOn,
	loadSide,
	readForm,
	save,
	type Side,
} from "./member-message";

type State = { welcome: Side; goodbye: Side };

export type WelcomeMsg =
	{ t: "edit" | "save" | "preview"; w: Which } | { t: "settings" };

const TAG = { edit: "e", save: "s", preview: "p", settings: "a" } as const;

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
	const problem = notPosted(ctx, w, s);
	const accent = problem ? ACCENT.warning : isOn(s) ? ACCENT.on : undefined;
	return container<WelcomeMsg>(accent === undefined ? {} : { accent }, [
		section<WelcomeMsg>(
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

/**
 * Why the message isn't posted although it has a channel or a text, and how many members
 * it couldn't be posted for (events.ts), if any.
 */
function notPosted(ctx: GuildCtx, w: Which, s: Side): string | undefined {
	const problem = missing(ctx, s);
	if (!s.missed || !isOn(s)) return problem;
	const { count, since, refused } = s.missed;
	const when = `<t:${Math.floor(since / 1000)}:R>`;
	const who =
		count === 1
			? `A member ${WORDS[w].joined} without it ${when}`
			: `${count} members ${WORDS[w].joined} without it since ${when}`;
	if (problem) return `${problem}. ${who}`;
	return refused
		? `${who}: Discord didn't let me post in <#${s.channel}>. Check that I have **View Channel** and **Send Messages** there`
		: `${who}. I can post in <#${s.channel}> now, so the next one gets it`;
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

const warn = (text: string) => ({ response: warning(text) });

export const messagesPanel = element<State, WelcomeMsg, InServer>({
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
		layout<WelcomeMsg>([
			settingsBackRow<WelcomeMsg>(ctx.t, { t: "settings" }),
			...WHICH.map((w) => card(ctx, w, state[w])),
			row<WelcomeMsg>(
				...WHICH.map((w) =>
					button<WelcomeMsg>({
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
		`${WORDS[w].title}: ${isOn(s[w]) ? `<#${s[w].channel}>${missing(ctx, s[w]) || s[w].missed ? " ⚠️ not posted" : ""}` : "off"}`;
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
