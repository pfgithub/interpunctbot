// UX PROPOSAL (branch only, for the owner's review in the demo): `/ticket` opens a private
// panel of the ticket settings, instead of a dozen subcommands, a message link to paste and
// a reaction to add.
//
// The panel says whether tickets work and what's missing, then has every setting on one
// card: the category (a menu of categories, with what's wrong with its permissions in
// plain words), the staff role pinged when a member first writes, the transcripts channel,
// when to close tickets nobody wrote in, the welcome message and a question members
// answer in a form before their ticket opens. "Post the button" asks, in a form, where to
// post it and what it says; "Open a test ticket" opens one for whoever pressed it.

import { ChannelType, PermissionFlagsBits as P } from "discord-api-types/v10";
import { durationFormat } from "../../../lib/durationFormat";
import {
	button,
	channelSelect,
	command,
	container,
	element,
	labelled,
	layout,
	message,
	modal,
	raw,
	reply,
	roleSelect,
	row,
	section,
	select,
	separator,
	textBlock,
	textInput,
	type Command,
	type Ctx,
} from "../../framework";
import { vetText } from "./commands";
import { createTicket, createTicketButton } from "./create";
import { botPermissionsIn } from "./dg";
import { ticketConfig, updateTicketConfig, type TicketConfig } from "./storage";

type Main = TicketConfig["main"];
type State = { main: Main };

type Part = "category" | "staff" | "transcripts" | "autoclose";

type Msg =
	| { t: "settings" }
	| { t: "set"; part: Part; values: string[] }
	| { t: "welcome" }
	| { t: "question" }
	| { t: "post" }
	| { t: "test" };

const WARNING = 0xc46800;
const ON = 0x23a55a;
const H = 60 * 60_000;
const CLOSE_AFTER = [H, 6 * H, 24 * H, 3 * 24 * H, 7 * 24 * H];
const NEVER = "never";

// ---------------------------------------------------------------- what's wrong

/** What stops tickets being made in the category, in the words of its settings page. */
function categoryProblem(ctx: Ctx, id: string): string | undefined {
	const guildId = ctx.guild!.id;
	const at = `<#${id}>`;
	if (!ctx.guilds.channel(id))
		return "⚠️ The ticket category was deleted: choose another.";
	const everyone = ctx.guilds.overwrites(id)?.find((o) => o.id === guildId);
	if (!everyone || everyone.allow & P.ViewChannel)
		return `⚠️ Everyone can see ${at}, so everyone would see every ticket. In the category's permissions, turn off **View Channel** for @everyone.`;
	if (everyone.deny & P.SendMessages)
		return `⚠️ @everyone can't send messages in ${at}, so members couldn't write in their ticket. In the category's permissions, set **Send Messages** for @everyone to neutral.`;
	const perms = botPermissionsIn(ctx, id);
	if (
		perms !== undefined &&
		(perms & (P.ViewChannel | P.ManageChannels)) !==
			(P.ViewChannel | P.ManageChannels)
	)
		return `⚠️ I need **View Channel** and **Manage Channels** in ${at} to make tickets. Turn them on for my role in the category's permissions.`;
	return undefined;
}

function transcriptsProblem(ctx: Ctx, id: string): string | undefined {
	const perms = botPermissionsIn(ctx, id);
	if (
		perms !== undefined &&
		(perms & (P.ViewChannel | P.SendMessages)) !==
			(P.ViewChannel | P.SendMessages)
	)
		return `⚠️ I can't send messages in <#${id}>, so transcripts won't be copied there.`;
	return undefined;
}

/** The staff roles the ping mentions (the panel only sets roles). */
const staffOf = (main: Main) =>
	[...(main.ping ?? "").matchAll(/<@&(\d+)>/g)].map((m) => m[1]!);

/** Tickets work once there's a category and a way to open one. */
function status(ctx: Ctx, main: Main): { ok: boolean; text: string } {
	if (!main.category)
		return { ok: false, text: "Not set up: choose a category." };
	if (categoryProblem(ctx, main.category))
		return {
			ok: false,
			text: "Members can't open tickets yet: fix the category.",
		};
	if (main.button)
		return {
			ok: true,
			text: `Ready: members open tickets with the button in <#${main.button.channel}>.`,
		};
	if (main.invitation)
		return {
			ok: true,
			text: `Ready: members open tickets by reacting in <#${main.invitation.channel}>.`,
		};
	return {
		ok: false,
		text: "Almost ready: post the button where members ask for help.",
	};
}

// ---------------------------------------------------------------- the panel

const quote = (text: string) =>
	text
		.split("\n")
		.map((l) => "> " + l)
		.join("\n");

function render(state: State, ctx: Ctx) {
	const main = state.main;
	const s = status(ctx, main);
	const category = main.category
		? categoryProblem(ctx, main.category)
		: undefined;
	const transcripts = main.transcripts
		? transcriptsProblem(ctx, main.transcripts)
		: undefined;
	const close = main.autoclose;
	const closeTimes =
		close === undefined || CLOSE_AFTER.includes(close)
			? CLOSE_AFTER
			: [...CLOSE_AFTER, close].sort((a, b) => a - b);
	return layout<Msg>([
		row<Msg>(button({ label: "‹ All settings", on: { t: "settings" } })),
		textBlock(raw(`## 🎫 Tickets\n-# ${s.text}`)),
		container<Msg>(
			{
				accent:
					category || transcripts ? WARNING : s.ok ? ON : undefined,
			},
			[
				textBlock(
					raw(
						"**Category**\n-# Each ticket is a channel in it that only the member and your staff can see.",
					),
				),
				row<Msg>(
					channelSelect<Msg>({
						placeholder: "Choose a category",
						defaults: main.category ? [main.category] : [],
						channelTypes: [ChannelType.GuildCategory],
						on: { t: "set", part: "category", values: [] },
					}),
				),
				...(category ? [textBlock(raw(category))] : []),
				textBlock(
					raw(
						"**Staff**\n-# Pinged when the member first writes in their ticket.",
					),
				),
				row<Msg>(
					roleSelect<Msg>({
						placeholder: "Nobody is pinged",
						min: 0,
						max: 5,
						defaults: staffOf(main),
						on: { t: "set", part: "staff", values: [] },
					}),
				),
				textBlock(
					raw(
						"**Transcripts**\n-# A copy of every message sent in tickets.",
					),
				),
				row<Msg>(
					channelSelect<Msg>({
						placeholder: "No transcripts",
						min: 0,
						defaults: main.transcripts ? [main.transcripts] : [],
						channelTypes: [ChannelType.GuildText],
						on: { t: "set", part: "transcripts", values: [] },
					}),
				),
				...(transcripts ? [textBlock(raw(transcripts))] : []),
				textBlock(
					raw(
						"**Close tickets nobody wrote in**\n-# When the member never writes.",
					),
				),
				row<Msg>(
					select<Msg>({
						placeholder: "Never",
						options: [
							{
								label: "Never",
								value: NEVER,
								default: close === undefined,
							},
							...closeTimes.map((ms) => ({
								label: `After ${durationFormat(ms)}`,
								value: String(ms),
								default: ms === close,
							})),
						],
						on: { t: "set", part: "autoclose", values: [] },
					}),
				),
				separator(),
				section<Msg>(
					[
						raw(
							`**Welcome message**\n${main.joinmsg ? quote(main.joinmsg) : "-# None: tickets start with the member's mention only."}`,
						),
					],
					button({ label: "Edit", on: { t: "welcome" } }),
				),
				section<Msg>(
					[
						raw(
							`**Question before it opens**\n${main.question ? quote(main.question) : "-# None: the ticket opens at once."}`,
						),
					],
					button({ label: "Edit", on: { t: "question" } }),
				),
			],
		),
		row<Msg>(
			button({
				label: main.button
					? "Post the button again"
					: "Post the button",
				emoji: "📮",
				style: main.button ? "secondary" : "primary",
				disabled: !main.category,
				on: { t: "post" },
			}),
			button({
				label: "Open a test ticket",
				disabled: !main.category || !!category,
				on: { t: "test" },
			}),
		),
	]);
}

// ---------------------------------------------------------------- forms

function welcomeForm(main: Main) {
	return modal<Msg>({
		title: "Welcome message",
		keepDraft: false,
		items: [
			labelled({
				label: "Welcome message",
				description:
					"At the top of every ticket, after the member's mention. {Name} is their name.",
				key: "welcome",
				input: textInput({
					style: "paragraph",
					required: false,
					maxLength: 1500,
					placeholder:
						"Thanks for reaching out! Staff will be with you soon.",
					...(main.joinmsg ? { value: main.joinmsg } : {}),
				}),
			}),
		],
		on: { t: "welcome" },
	});
}

function questionForm(main: Main) {
	return modal<Msg>({
		title: "Question before it opens",
		keepDraft: false,
		items: [
			labelled({
				label: "Question",
				description:
					"Members answer it in a form; the answer starts their ticket. Empty: no question.",
				key: "question",
				input: textInput({
					required: false,
					maxLength: 45,
					placeholder: "What do you need help with?",
					...(main.question ? { value: main.question } : {}),
				}),
			}),
		],
		on: { t: "question" },
	});
}

function postForm(ctx: Ctx, main: Main) {
	return modal<Msg>({
		title: "Post the button",
		keepDraft: false,
		items: [
			labelled({
				label: "Channel",
				description: "Where members ask for help.",
				key: "channel",
				input: {
					type: "channelSelect",
					channelTypes: [
						ChannelType.GuildText,
						ChannelType.GuildAnnouncement,
					],
					...(main.button ? { defaults: [main.button.channel] } : {}),
				},
			}),
			labelled({
				label: "Message",
				key: "text",
				input: textInput({
					style: "paragraph",
					maxLength: 1000,
					value: "**Need help?** Open a ticket: a private channel with the staff.",
				}),
			}),
			labelled({
				label: "Button",
				key: "label",
				input: textInput({ maxLength: 80, value: "Open a ticket" }),
			}),
		],
		on: { t: "post" },
	});
}

// ---------------------------------------------------------------- answering

const warn = (text: string) =>
	reply(raw(text), { visibility: "private", tone: "warning" });

const TAG = {
	settings: "a",
	set: "v",
	welcome: "w",
	question: "q",
	post: "p",
	test: "t",
} as const;
const PARTS: Part[] = ["category", "staff", "transcripts", "autoclose"];
const PLAIN = ["settings", "welcome", "question", "post", "test"] as const;

export const ticketPanel = element<State, Msg>({
	kind: "TICKETS",
	requires: { guild: true, runner: ["manage_bot"] },
	encode: (msg) => (msg.t === "set" ? [TAG.set, msg.part] : [TAG[msg.t]]),
	decode([tag, a, ...rest]) {
		if (tag === TAG.set) {
			const p = PARTS.find((x) => x === a);
			return p ? { t: "set", part: p, values: rest } : undefined;
		}
		const t = PLAIN.find((k) => TAG[k] === tag);
		return t ? { t } : undefined;
	},
	render,
	async update(state, msg, ctx) {
		const guildId = ctx.guild!.id;
		const save = async (change: (main: Main) => void) => ({
			state: { main: (await updateTicketConfig(guildId, change)).main },
		});
		switch (msg.t) {
			case "settings":
				return {
					response: warn(
						"UX proposal: the settings panel this goes back to isn't built yet.",
					),
				};
			case "set": {
				const v = msg.values;
				switch (msg.part) {
					case "category":
						return v[0]
							? await save((m) => void (m.category = v[0]))
							: {};
					case "transcripts":
						return await save((m) => {
							if (v[0]) m.transcripts = v[0];
							else delete m.transcripts;
						});
					case "staff": {
						const text = v.map((id) => `<@&${id}>`).join(" ");
						const vetted = vetText(ctx, text, "the staff ping");
						const result = await save((m) => {
							if (vetted.text) {
								m.ping = vetted.text;
								m.pingMentions = vetted.mentions;
							} else {
								delete m.ping;
								delete m.pingMentions;
							}
						});
						return vetted.warnings.length
							? {
									...result,
									response: warn(
										vetted.warnings.join("\n") +
											" Turn on **Allow anyone to @mention this role** in the role's settings.",
									),
								}
							: result;
					}
					case "autoclose": {
						const ms = Number(v[0]);
						return await save((m) => {
							if (v[0] && v[0] !== NEVER && ms > 0)
								m.autoclose = ms;
							else delete m.autoclose;
						});
					}
				}
				return {};
			}
			case "welcome": {
				if (!ctx.input?.fields.has("welcome"))
					return { modal: welcomeForm(state.main) };
				const vetted = vetText(
					ctx,
					ctx.input.text("welcome").trim(),
					"the welcome message",
				);
				const result = await save((m) => {
					m.joinmsg = vetted.text;
					m.joinmsgMentions = vetted.mentions;
				});
				return vetted.warnings.length
					? { ...result, response: warn(vetted.warnings.join("\n")) }
					: result;
			}
			case "question": {
				if (!ctx.input?.fields.has("question"))
					return { modal: questionForm(state.main) };
				const q = ctx.input.text("question").trim();
				return await save((m) => {
					if (q) m.question = q;
					else delete m.question;
				});
			}
			case "post": {
				if (!state.main.category) return {};
				if (!ctx.input?.fields.has("label"))
					return { modal: postForm(ctx, state.main) };
				const channel = ctx.input.chosen("channel")[0];
				const label = ctx.input.text("label").trim() || "Open a ticket";
				const text = ctx.input.text("text").trim();
				if (!channel) return {};
				const perms = botPermissionsIn(ctx, channel);
				if (
					perms !== undefined &&
					(perms & (P.ViewChannel | P.SendMessages)) !==
						(P.ViewChannel | P.SendMessages)
				)
					return {
						response: warn(
							`I can't send messages in <#${channel}>. Give my role **View Channel** and **Send Messages** there, then post it again.`,
						),
					};
				const posted = await ctx.discord.send(
					channel,
					message(raw(text || "​"), [
						[
							button({
								label,
								emoji: "🎫",
								style: "primary",
								customId: createTicketButton.id(),
							}),
						],
					]),
				);
				return await save((m) => {
					m.button = { channel, message: posted.id };
				});
			}
			case "test": {
				if (!state.main.category) return {};
				const opened = await createTicket(
					{ ...ctx, guild: ctx.guild! },
					{ id: ctx.user.id, name: ctx.user.name },
					"🧪",
				);
				return {
					state: { main: (await ticketConfig(guildId)).main },
					response: reply(
						raw(
							"problem" in opened
								? "I couldn't open a ticket: the category is full or gone."
								: `Your test ticket: <#${opened.channel}>. Close it with its Close button.`,
						),
						{ visibility: "private" },
					),
				};
			}
		}
	},
});

export const panelCommand: Command = command({
	name: "ticket",
	docs: {
		// the guide is /help/ticket
		path: "/help/ticket/panel",
		usage: "ticket",
		description:
			"Set up tickets: a panel of every ticket setting, with a button to post where members open them.",
		examples: [],
		noExamples: "The panel is interactive: see the guide above.",
	},
	args: {},
	requires: { guild: true, runner: ["manage_bot"] },
	async run(ctx) {
		return ticketPanel.create(
			ctx,
			{ main: (await ticketConfig(ctx.guild!.id)).main },
			{ visibility: "private" },
		);
	},
});
