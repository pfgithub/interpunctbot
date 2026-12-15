// The /settings page for messages kept at the bottom of a channel (and `/msgs pinbottom`,
// `ip!pinbottom`): each channel's message with Edit and Stop, and Keep a message at the
// bottom. The form takes the channel and the text, or a design code from the website.
// Saving posts the message at once (no waiting for the next message), and Stop deletes the
// copy posted last.

import { hasPermissions } from "../../../lib/permissions";
import { ChannelType, PermissionFlagsBits as P } from "discord-api-types/v10";
import { logger } from "../../../observability/log";
import { backToSettings } from "../settings/back";
import {
	arg,
	boxValue,
	button,
	command,
	container,
	designHint,
	element,
	labelled,
	layout,
	MAX_MODAL_TEXT,
	modal,
	modalText,
	raw,
	readBox,
	reply,
	row,
	selectInput,
	setterMentions,
	storedDesign,
	textBlock,
	textInput,
	withoutUnsendable,
	type Command,
	type Ctx,
	type Design,
	type GuildCtx,
	type InServer,
	type Response,
} from "../../framework";
import { forgetLastPost, repost } from "./repost";
import { loadAllPinbottoms, updatePinbottom } from "./storage";
import { plural } from "../../../lib/text";

const log = logger("pinbottom");

/** a channel's message as the page shows it: its text or design's texts, and the design */
type Pin = { channel: string; message: string; design?: Design };
type State = { pins: Pin[] };
type Msg =
	| { t: "add" }
	| { t: "edit"; i: number }
	| { t: "stop"; i: number }
	| { t: "settings" };

/** A message holds at most 40 components: four per channel, the rest listed by name. */
const SHOWN = 8;

const manageServer: InServer = { guild: true, runner: ["manage_server"] };

async function load(guildId: string): Promise<State> {
	return {
		pins: (await loadAllPinbottoms(guildId)).map(({ channel, pin }) => {
			const design = storedDesign(pin.design);
			return {
				channel,
				message: pin.message ?? "",
				...(design ? { design } : {}),
			};
		}),
	};
}

/** The start of a message, as a quote. */
function preview(text: string): string {
	const lines = text.split("\n").slice(0, 3).join("\n");
	const short = lines.length > 200 ? lines.slice(0, 199) + "…" : lines;
	return (
		short
			.split("\n")
			.map((l) => "> " + l)
			.join("\n") + (text.length > short.length ? "\n> …" : "")
	);
}

function render(state: State) {
	const shown = state.pins.slice(0, SHOWN);
	const hidden = state.pins.slice(SHOWN);
	return layout<Msg>([
		row<Msg>(button({ label: "‹ All settings", on: { t: "settings" } })),
		textBlock(
			raw(
				"## 📌 Kept at the bottom\n-# A message I post again after each new message in its channel, so it's always the last one (at most once every 5 seconds).",
			),
		),
		container<Msg>(
			{},
			shown.length
				? shown.flatMap((p, i) => [
						textBlock(
							raw(
								`**<#${p.channel}>**${p.design ? " ✨" : ""}\n${preview(p.message)}`,
							),
						),
						row<Msg>(
							button({ label: "Edit", on: { t: "edit", i } }),
							button({
								label: "Stop",
								style: "secondary",
								on: { t: "stop", i },
							}),
						),
					])
				: [
						textBlock(
							raw(
								"-# None yet. Rules or a how-to that should never scroll away go well here.",
							),
						),
					],
		),
		...(hidden.length
			? [
					textBlock(
						raw(
							`-# And ${hidden.map((p) => `<#${p.channel}>`).join(", ")}: to change one, keep a message there again and it replaces the old one.`,
						),
					),
				]
			: []),
		row<Msg>(
			button({
				label: "Keep a message at the bottom",
				emoji: "📌",
				style: "primary",
				on: { t: "add" },
			}),
		),
	]);
}

function form(msg: Msg, pin?: Pin) {
	const value = pin ? boxValue(pin.message, pin.design) : "";
	return modal<Msg>({
		title: pin ? "Edit the message" : "Keep a message at the bottom",
		keepDraft: false,
		items: [
			labelled({
				label: "Channel",
				key: "channel",
				input: selectInput({
					type: "channelSelect",
					channelTypes: [ChannelType.GuildText],
					defaults: pin ? [pin.channel] : [],
				}),
			}),
			labelled({
				label: "Message",
				description:
					"Text, or a design code from the website. Mentions need Mention Everyone.",
				key: "message",
				input: textInput({
					style: "paragraph",
					maxLength: MAX_MODAL_TEXT,
					...(value ? { value } : {}),
				}),
			}),
			modalText(raw(designHint(pin?.message ?? "", pin?.design))),
		],
		on: msg,
	});
}

const warn = (text: string) =>
	reply(raw(text), { visibility: "private", tone: "warning" });

/** Why the bot can't post in the channel, or undefined if it can. */
function cannotPost(ctx: Ctx, channelId: string): string | undefined {
	const channel = ctx.guilds.channel(channelId);
	if (channel?.type !== (ChannelType.GuildText as number))
		return "Choose a text channel.";
	const perms = ctx.guilds.botPermissionsFor(channelId);
	if (hasPermissions(perms, P.SendMessages) === false)
		return `I can't send messages in <#${channelId}>. Give me Send Messages there, then try again.`;
	return undefined;
}

/** Stops the channel's message and deletes the copy posted last, if there is one. */
async function stop(ctx: GuildCtx, channelId: string) {
	const lastCopy = await updatePinbottom(ctx.guild.id, channelId, (p) => {
		const last = p.lastCopy;
		delete p.message;
		delete p.mentions;
		delete p.design;
		delete p.lastCopy;
		return last;
	});
	forgetLastPost(channelId);
	if (lastCopy)
		await ctx.discord
			.deleteMessages(channelId, [lastCopy])
			// deleted already, or no permission: it's stopped all the same
			.catch((e: unknown) =>
				log.warn("deleting the last copy failed", { err: e }),
			);
}

export const pinbottomPanel = element<State, Msg, InServer>({
	kind: "PINBOTTOM",
	home: (ctx) => load(ctx.guild.id),
	openedBy: { slash: "msgs pinbottom", text: "pinbottom" },
	requires: manageServer,
	encode: (msg) =>
		msg.t === "edit" || msg.t === "stop"
			? [msg.t[0]!, String(msg.i)]
			: [msg.t[0]!],
	decode([tag, i]) {
		if (tag === "a") return { t: "add" };
		if (tag === "s" && i === undefined) return { t: "settings" };
		const n = Number(i);
		if (!Number.isInteger(n) || n < 0) return undefined;
		if (tag === "e") return { t: "edit", i: n };
		if (tag === "s") return { t: "stop", i: n };
		return undefined;
	},
	render,
	async update(state, msg, ctx) {
		if (msg.t === "settings")
			return { response: await backToSettings(ctx) };
		const guildId = ctx.guild.id;
		const pin = msg.t === "add" ? undefined : state.pins[msg.i];
		// an index this message doesn't list: the page as it is now
		if (msg.t !== "add" && !pin) return { state: await load(guildId) };
		if (msg.t === "stop") {
			if (pin) await stop(ctx, pin.channel);
			return { state: await load(guildId) };
		}
		if (!ctx.input?.fields.has("message")) return { modal: form(msg, pin) };
		const channel = ctx.input.chosen("channel")[0];
		if (!channel) return { response: warn("Choose a channel.") };
		const refused = cannotPost(ctx, channel);
		if (refused) return { response: warn(refused) };
		let removed = false;
		const box = readBox(ctx.input.text("message"), (t) => {
			const vetted = withoutUnsendable(ctx, t, "all");
			removed ||= vetted.removed;
			return vetted.text;
		});
		if ("problem" in box) return { response: warn(box.problem) };
		if (!box.text) return { response: warn("Write the message to keep.") };
		if (pin && pin.channel !== channel) await stop(ctx, pin.channel);
		await updatePinbottom(guildId, channel, (p) => {
			p.message = box.text;
			p.mentions = setterMentions(ctx, box.text);
			if (box.design) p.design = box.design;
			else delete p.design;
		});
		forgetLastPost(channel);
		await repost(ctx, channel).catch((e: unknown) =>
			log.warn("posting it at once failed", { err: e }),
		);
		return {
			state: await load(guildId),
			...(removed
				? {
						response: warn(
							"I took the mentions out: only someone with **Mention Everyone** can put @everyone, @here, members or roles in it.",
						),
					}
				: {}),
		};
	},
});

export const pinbottomCommand: Command = command({
	name: "pinbottom",
	slash: { name: "msgs pinbottom" },
	docs: {
		args: { old: { hidden: true } },
		path: "/help/channels/pinbottom",
		description:
			"Keep a message at the bottom of a channel: I post it again after each new message there. Opens the list of them, to add, edit or stop one.",
		extendedDescription:
			"After someone sends a message in the channel, {Interpunct} posts the message again and deletes its previous copy, at most once every 5 seconds. Each channel can have one. The message can be text or a design from the website. It's also in {Command|settings}. Who can use it: Manage Server.",
		examples: [],
		noExamples: "The list is interactive.",
	},
	args: {
		old: arg.textOnly(
			arg.words({
				description:
					"What older versions took (a channel and a message)",
			}),
		),
	},
	requires: manageServer,
	async run(ctx, { old }) {
		const page = await pinbottomPanel.create(
			ctx,
			await load(ctx.guild.id),
			{
				visibility: "private",
			},
		);
		return old
			? {
					kind: "warned",
					warnings: [
						raw(
							"I didn't save what you typed after `pinbottom`: messages kept at the bottom are set here now.",
						),
					],
					response: page,
				}
			: page;
	},
});

/** /settings: the page, in place of the pressed message. */
export async function pinbottomPage(ctx: GuildCtx): Promise<Response> {
	return pinbottomPanel.swapIn(ctx, await load(ctx.guild.id));
}

export async function pinbottomSummary(ctx: GuildCtx): Promise<string> {
	const n = (await loadAllPinbottoms(ctx.guild.id)).length;
	return n ? `In ${n} ${plural(n, "channel")}` : "None yet.";
}
