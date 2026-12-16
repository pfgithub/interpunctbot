// The /settings page for messages kept at the bottom of a channel (and `/msgs pinbottom`,
// `ip!pinbottom`): each channel's message with Edit and Stop, and Keep a message at the
// bottom. The form takes the channel and the text, or a design code from the website.
// Saving posts the message at once (no waiting for the next message), and Stop deletes the
// copy posted last.

import { ChannelType } from "discord-api-types/v10";
import { logger } from "../../../observability/log";
import { openSettings } from "../settings";
import {
	areaHeader,
	type SettingsArea,
	arg,
	boxValue,
	button,
	cantPostIn,
	type Catalog,
	channelMention,
	command,
	type Command,
	container,
	type Design,
	designHint,
	element,
	type GuildCtx,
	type InServer,
	labelled,
	layout,
	manageServer,
	MAX_MODAL_TEXT,
	modal,
	modalText,
	type Plain,
	readBox,
	type Response,
	row,
	selectInput,
	setterMentions,
	storedDesign,
	textBlock,
	textInput,
	warning,
	withoutUnsendable,
	presserCantPostIn,
	tooLongToPost,
	withWarnings,
	type Ctx,
	userMarkdown,
} from "../../framework";
import { deleteCopy, forgetLastPost, repost } from "./repost";
import { loadAllPinbottoms, updatePinbottom } from "./storage";
import { truncate } from "../../../lib/text";
import type { ChannelId } from "../../../lib/snowflake";

const log = logger("pinbottom");

/** a channel's message as the page shows it: its text or design's texts, and the design */
type Pin = { channel: ChannelId; message: string; design?: Design };
type State = { pins: Pin[] };
type Msg =
	| { t: "add" }
	| { t: "edit"; i: number }
	| { t: "stop"; i: number }
	| { t: "settings" };

/** Each press's tag in its custom_id; posted panels keep theirs, so they don't change. */
const TAG = { add: "a", edit: "e", stop: "s", settings: "b" } as const;

/** A message holds at most 40 components: four per channel, the rest listed by name. */
const SHOWN = 8;

async function load(guildId: string): Promise<State> {
	return {
		pins: (await loadAllPinbottoms(guildId)).map(({ channel, pin }) => {
			const design = storedDesign(pin.design);
			return {
				channel,
				message: pin.message,
				...(design ? { design } : {}),
			};
		}),
	};
}

/** The start of a message, as a quote. */
function preview(text: string): string {
	const lines = text.split("\n").slice(0, 3).join("\n");
	const short = truncate(lines, 200);
	return (
		short
			.split("\n")
			.map((l) => "> " + l)
			.join("\n") + (text.length > short.length ? "\n> …" : "")
	);
}

function render(state: State, ctx: Ctx) {
	const shown = state.pins.slice(0, SHOWN);
	const hidden = state.pins.slice(SHOWN);
	return layout<Msg>([
		...areaHeader<Msg>(
			ctx.t,
			pinbottomArea,
			{ t: "settings" },
			ctx.t.pinbottom.panel.about,
		),
		container<Msg>(
			{},
			shown.length
				? shown.flatMap((p, i) => [
						textBlock(
							ctx.t.pinbottom.panel.pin(
								channelMention(p.channel),
								p.design !== undefined,
								// the server's own text, quoted
								userMarkdown(preview(p.message)),
							),
						),
						row<Msg>(
							button({
								label: ctx.t.pinbottom.panel.edit,
								on: { t: "edit", i },
							}),
							button({
								label: ctx.t.pinbottom.panel.stop,
								style: "secondary",
								on: { t: "stop", i },
							}),
						),
					])
				: [textBlock(ctx.t.pinbottom.panel.none)],
		),
		...(hidden.length
			? [
					textBlock(
						ctx.t.pinbottom.panel.more(
							hidden.map((p) => channelMention(p.channel)),
						),
					),
				]
			: []),
		row<Msg>(
			button({
				label: ctx.t.pinbottom.panel.add,
				emoji: "📌",
				style: "primary",
				on: { t: "add" },
			}),
		),
	]);
}

function form(t: Catalog, msg: Msg, pin?: Pin) {
	const value = pin ? boxValue(pin.message, pin.design) : "";
	return modal<Msg>({
		title: pin ? t.pinbottom.form.editTitle : t.pinbottom.form.addTitle,
		keepDraft: false,
		items: [
			labelled({
				label: t.pinbottom.form.channel,
				key: "channel",
				input: selectInput({
					type: "channelSelect",
					channelTypes: [ChannelType.GuildText],
					defaults: pin ? [pin.channel] : [],
				}),
			}),
			labelled({
				label: t.pinbottom.form.message,
				description: t.pinbottom.form.messageDescription,
				key: "message",
				input: textInput({
					style: "paragraph",
					maxLength: MAX_MODAL_TEXT,
					...(value ? { value } : {}),
				}),
			}),
			// the framework's hint, which is markdown
			modalText(
				userMarkdown(designHint(pin?.message ?? "", pin?.design)),
			),
		],
		on: msg,
	});
}

/** Stops the channel's message and deletes the copy posted last, if there is one. */
async function stop(ctx: GuildCtx, channelId: ChannelId) {
	const lastCopy = await updatePinbottom(ctx.guild.id, channelId, (p) => {
		const last = p.lastCopy;
		delete p.message;
		delete p.mentions;
		delete p.design;
		delete p.lastCopy;
		return last;
	});
	forgetLastPost(channelId);
	// it's stopped all the same
	if (lastCopy) await deleteCopy(ctx, channelId, lastCopy, "the last copy");
}

export const pinbottomPanel = element<State, Msg, InServer>({
	kind: "PINBOTTOM",
	home: (ctx) => load(ctx.guild.id),
	openedBy: { slash: "msgs pinbottom", text: "pinbottom" },
	requires: manageServer,
	encode: (msg) =>
		msg.t === "edit" || msg.t === "stop"
			? [TAG[msg.t], String(msg.i)]
			: [TAG[msg.t]],
	decode([tag, i]) {
		if (tag === TAG.add) return { t: "add" };
		// a panel posted before settings had its own tag sent "s" alone
		if (tag === TAG.settings || (tag === TAG.stop && i === undefined))
			return { t: "settings" };
		const n = Number(i);
		if (!Number.isInteger(n) || n < 0) return undefined;
		if (tag === TAG.edit) return { t: "edit", i: n };
		if (tag === TAG.stop) return { t: "stop", i: n };
		return undefined;
	},
	render,
	async update(state, msg, ctx) {
		if (msg.t === "settings") return { response: await openSettings(ctx) };
		const guildId = ctx.guild.id;
		const pin = msg.t === "add" ? undefined : state.pins[msg.i];
		// an index this message doesn't list: the page as it is now
		if (msg.t !== "add" && !pin) return { state: await load(guildId) };
		if (msg.t === "stop") {
			if (pin) await stop(ctx, pin.channel);
			return { state: await load(guildId) };
		}
		if (!ctx.input?.fields.has("message"))
			return { modal: form(ctx.t, msg, pin) };
		// the channel menu's value
		const channel = ctx.input.channels("channel")[0];
		if (!channel)
			return { response: warning(ctx.t.pinbottom.panel.chooseChannel) };
		const refused =
			presserCantPostIn(ctx, channel) ?? cantPostIn(ctx, channel);
		// the framework's sentences, which are markdown
		if (refused)
			return {
				response: warning(
					ctx.t.pinbottom.panel.cantPost(userMarkdown(refused)),
				),
			};
		let removed = false;
		const box = readBox(ctx.input.text("message"), (t) => {
			const vetted = withoutUnsendable(ctx, t, "all");
			removed ||= vetted.removed;
			return vetted.text;
		});
		// readBox's and tooLongToPost's sentences are the framework's markdown
		if ("problem" in box)
			return { response: warning(userMarkdown(box.problem)) };
		if (!box.text)
			return { response: warning(ctx.t.pinbottom.panel.noText) };
		const tooLong = box.design ? undefined : tooLongToPost(box.text);
		if (tooLong) return { response: warning(userMarkdown(tooLong)) };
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
						response: warning(
							ctx.t.pinbottom.panel.mentionsRemoved,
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
		description: (t) => t.pinbottom.command.description,
		extendedDescription: (t) => t.pinbottom.command.extendedDescription,
		examples: [],
		noExamples: "The list is interactive.",
	},
	args: {
		old: arg.textOnly(
			arg.words({
				description: (t) => t.pinbottom.command.args.old,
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
		return withWarnings(
			old ? [ctx.t.pinbottom.command.oldIgnored] : [],
			page,
		);
	},
});

/** /settings: the page, in place of the pressed message. */
async function pinbottomPage(ctx: GuildCtx): Promise<Response> {
	return pinbottomPanel.swapIn(ctx, await load(ctx.guild.id));
}

async function pinbottomSummary(ctx: GuildCtx): Promise<Plain> {
	const n = (await loadAllPinbottoms(ctx.guild.id)).length;
	return n ? ctx.t.pinbottom.area.summary(n) : ctx.t.pinbottom.area.none;
}

/** Its part of /settings. */
export const pinbottomArea: SettingsArea = {
	id: "pinbottom",
	tag: "p",
	icon: "📌",
	name: (t) => t.pinbottom.area.name,
	about: (t) => t.pinbottom.area.about,
	order: 50,
	open: pinbottomPage,
	summary: pinbottomSummary,
};
