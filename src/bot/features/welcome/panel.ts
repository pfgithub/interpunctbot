// UX PROPOSAL (branch only, for the owner's review in the demo): `ip!messages` and
// `/msgs setup` open a small private panel for the welcome and goodbye messages, instead
// of four set/remove commands that take the channel and the whole message as arguments.
//
// The panel is two lines, one per message: on or off, the channel, the start of the text,
// and an Edit button. Edit opens a form with a channel picker and the text (several lines,
// prefilled with the current text, {Mention} and {Name} explained beside it). A message is
// on when it has both; without a channel or text it is off. Whatever the form has is
// saved, even unfinished or in a channel inter·punct can't post in yet: the panel shows
// what's missing under the message, and opens with it again later. Preview shows the
// whole message privately, with the person pressing it as the member.
//
// Not done in the proposal: docs, tests, and retiring the old commands (they still work).

import { stripMentions } from "../../../lib/text";
import { ChannelType, PermissionFlagsBits as P } from "discord-api-types/v10";
import {
	button,
	command,
	container,
	element,
	escapeNoPings,
	hasMentionEveryone,
	labelled,
	layout,
	modal,
	modalText,
	raw,
	reply,
	row,
	section,
	selectInput,
	separator,
	setterMentions,
	textBlock,
	textInput,
	textWithMentions,
	type Command,
	type Ctx,
} from "../../framework";
import { memberMessage, setMemberMessage, type Which } from "./storage";

type Side = {
	channel: string | undefined;
	/** empty: off */
	message: string;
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

/** The start of the message's first line, as plain text. */
function gist(message: string): string {
	const line = message
		.split("\n")[0]!
		.replace(/[*_~`|>#]/g, "")
		.trim();
	const short = line.length > 48 ? line.slice(0, 47).trimEnd() + "…" : line;
	return escapeNoPings(
		short + (message.includes("\n") && short === line ? " …" : ""),
	);
}

function summary(ctx: Ctx, w: Which, s: Side) {
	const words = WORDS[w];
	const problem = s.channel ? cantPost(ctx, s.channel) : undefined;
	const on = !!(s.message && s.channel);
	const status = on ? `<#${s.channel}>` : "Off";
	// what keeps it from being posted, right under it
	const warning = problem
		? `-# ⚠️ ${problem}: give inter·punct **Send Messages** there, or choose another channel.`
		: s.message && !s.channel
			? "-# ⚠️ No channel: choose one to turn it on."
			: s.channel && !s.message
				? "-# ⚠️ No message: write one to turn it on."
				: undefined;
	return section<Msg>(
		[
			raw(`${words.icon} **${words.Name}** · ${status}`),
			raw(
				s.message
					? `-# ${gist(s.message)}`
					: `-# Nothing is posted when someone ${words.when}.`,
			),
			...(warning ? [raw(warning)] : []),
		],
		button({ label: "Edit", on: { t: "edit", w } }),
	);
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
				}
			: s.channel || s.message
				? {
						action: "none",
						kept: {
							message: s.message,
							...(s.channel ? { channel: s.channel } : {}),
							...(s.mentions ? { mentions: s.mentions } : {}),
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
			container<Msg>({}, [
				// the panel is one page of a settings panel that isn't built yet
				row<Msg>(
					button({
						label: "‹ All settings",
						on: { t: "settings" },
					}),
				),
				textBlock(
					raw(
						"**Welcome and goodbye messages**\n-# Posted when someone joins or leaves the server.",
					),
				),
				separator(),
				...WHICH.map((w) => summary(ctx, w, state[w])),
				separator({ divider: true }),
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
		]),
	async update(state, msg, ctx) {
		if (msg.t === "settings")
			return warn(
				"UX proposal: the settings panel this goes back to isn't built yet.",
			);
		const guildId = ctx.guild!.id;
		const s = state[msg.w];
		const words = WORDS[msg.w];
		switch (msg.t) {
			case "edit":
				return { modal: form(msg.w, s) };
			case "save": {
				// no channel chosen: the message is off
				const channel = ctx.input?.chosen("channel")[0];
				let message = ctx.input?.text("message") ?? "";
				let note: string | undefined;
				if (!hasMentionEveryone(ctx)) {
					const stripped = stripMentions(message);
					if (stripped !== message)
						note =
							"Other mentions were removed: only someone with **Mention Everyone** can put @everyone, @here, members or roles in it.";
					message = stripped;
				}
				message = message.trim();
				// saved as it is: what's missing shows in the panel
				const side: Side = {
					channel,
					message,
					...(message
						? { mentions: setterMentions(ctx, message) }
						: {}),
				};
				await save(guildId, msg.w, side);
				const next = { ...state, [msg.w]: side };
				return note ? { state: next, ...warn(note) } : { state: next };
			}
			case "preview": {
				if (!s.message) return {};
				return {
					response: reply(
						layout([
							container({}, [
								textBlock(
									raw(
										`-# Preview: ${s.channel ? `posted in <#${s.channel}>` : "with a channel, posted"} when someone ${words.when}, here with you as ${words.member}`,
									),
								),
								separator({ divider: true }),
								textBlock(
									textWithMentions(filled(ctx, s.message), {
										parse: [],
										users: [],
										roles: [],
									}),
								),
							]),
						]),
						{ visibility: "private" },
					),
				};
			}
		}
	},
});

function form(w: Which, s: Side) {
	const words = WORDS[w];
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
				description: "Empty: the message is off.",
				key: "message",
				input: textInput({
					style: "paragraph",
					value: s.message || words.start,
					required: false,
					maxLength: 2000,
				}),
			}),
			modalText(
				raw(
					`-# \`{Mention}\` mentions ${words.member}${w === "welcome" ? " (it pings only them)" : ""} and \`{Name}\` is their name. Markdown and several lines work.`,
				),
			),
			modalText(
				raw(
					"-# To put a mention or a custom emoji in it: send it in any channel, then right-click the message (long-press on mobile), **Copy Text**, and paste it here.",
				),
			),
		],
		on: { t: "save", w },
	});
}

async function loadSide(guildId: string, w: Which): Promise<Side> {
	const e = await memberMessage(guildId, w);
	if (!e) return { channel: undefined, message: "" };
	if (e.action === "none")
		return {
			channel: e.kept?.channel,
			message: e.kept?.message ?? "",
			...(e.kept?.mentions ? { mentions: e.kept.mentions } : {}),
		};
	return {
		// an old config's "{SystemMessagesChannel}" shows as no channel chosen yet
		channel: e.channel.startsWith("{") ? undefined : e.channel,
		message: e.message,
		...(e.mentions ? { mentions: e.mentions } : {}),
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
		noExamples: "UX proposal: the panel is interactive",
		hidden: true,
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
