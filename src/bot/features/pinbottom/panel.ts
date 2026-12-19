// The /settings page for messages kept at the bottom of a channel (and `/msgs pinbottom`,
// `ip!pinbottom`): each channel's message with Edit and Stop, and Keep a message at the
// bottom. The form takes the channel, the text or a design code from the website, and the
// wait between copies.
// Saving posts the message at once (no waiting for the next message), and Stop deletes the
// copy posted last. What can't be posted (a text too long or a design code that doesn't
// read, a channel I or the presser can't send messages in) is saved as it was typed all the
// same, with a warning; the page says what's wrong under the message, and it isn't posted
// until that's fixed.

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
	readBoxAsTyped,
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
	withWarnings,
	type Ctx,
	joinText,
	type Text,
	unpostable,
	userMarkdown,
} from "../../framework";
import { deleteCopy, forgetLastPost, repost } from "./repost";
import {
	DEFAULT_WAIT_SECONDS,
	loadAllPinbottoms,
	updatePinbottom,
	WAIT_CHOICES,
	waitOf,
} from "./storage";
import { truncate } from "../../../lib/text";
import type { ChannelId } from "../../../lib/snowflake";

const log = logger("pinbottom");

/**
 * a channel's message as the page shows it: its text or design's texts, the design, and
 * whether whoever saved it last can't send messages in the channel (storage.ts)
 */
type Pin = {
	channel: ChannelId;
	message: string;
	design?: Design;
	setterCantPost?: true;
	/** seconds between copies at least */
	waitSeconds: number;
};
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
				waitSeconds: waitOf(pin),
				...(design ? { design } : {}),
				...(pin.setterCantPost ? { setterCantPost: true } : {}),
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

/** What keeps the channel's message from being posted, as sentences; undefined if nothing. */
function problemOf(ctx: Ctx, p: Pin): Text | undefined {
	const refused = cantPostIn(ctx, p.channel);
	const problems = [
		unpostable(ctx.t, p.message, !!p.design),
		// the framework's sentence is without its full stop
		refused
			? ctx.t.framework.format.sentence(refused)
			: p.setterCantPost
				? ctx.t.pinbottom.panel.setterCantPost(
						channelMention(p.channel),
					)
				: undefined,
	].filter((x) => x !== undefined);
	return problems.length ? joinText(problems, " ") : undefined;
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
				? shown.flatMap((p, i) => {
						const problem = problemOf(ctx, p);
						const pin = ctx.t.pinbottom.panel.pin(
							channelMention(p.channel),
							p.design !== undefined,
							// the server's own text, quoted
							userMarkdown(preview(p.message)),
							p.waitSeconds === DEFAULT_WAIT_SECONDS
								? undefined
								: ctx.t.framework.format.duration(
										p.waitSeconds * 1000,
									),
						);
						return [
							textBlock(
								problem
									? ctx.t.pinbottom.panel.notPosted(
											pin,
											problem,
										)
									: pin,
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
						];
					})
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
	const wait = pin?.waitSeconds ?? DEFAULT_WAIT_SECONDS;
	return modal<Msg>({
		title: pin ? t.pinbottom.form.editTitle : t.pinbottom.form.addTitle,
		items: [
			labelled({
				label: t.pinbottom.form.channel,
				key: "channel",
				input: selectInput({
					type: "channelSelect",
					channelTypes: [
						ChannelType.GuildText,
						ChannelType.GuildAnnouncement,
					],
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
			modalText(designHint(t, pin?.message ?? "", pin?.design)),
			labelled({
				label: t.pinbottom.form.wait,
				description: t.pinbottom.form.waitDescription,
				key: "wait",
				input: selectInput({
					type: "select",
					options: WAIT_CHOICES.map((s) => ({
						label: t.framework.format.duration(s * 1000),
						value: String(s),
						default: s === wait,
					})),
				}),
			}),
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
		delete p.waitSeconds;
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
		// the channel menu's value: it's required, so Discord sends one
		const channel = ctx.input.channels("channel")[0];
		if (!channel) throw new Error("pinbottom form without a channel");
		const notYours = presserCantPostIn(ctx, channel);
		// a form opened before it had the wait keeps the channel's
		const chosenWait = ctx.input.fields.has("wait")
			? Number(ctx.input.chosen("wait")[0])
			: undefined;
		let removed = false;
		const box = readBoxAsTyped(ctx.t, ctx.input.text("message"), (t) => {
			const vetted = withoutUnsendable(ctx, t, "all");
			removed ||= vetted.removed;
			return vetted.text;
		});
		// nothing typed: nothing to keep
		if (!box.text)
			return { response: warning(ctx.t.pinbottom.panel.noText) };
		// saved as it was typed, whatever keeps it from being posted
		const refused = notYours ?? cantPostIn(ctx, channel);
		const problems = [
			// the framework's sentence is without its full stop
			...(refused ? [ctx.t.framework.format.sentence(refused)] : []),
			...(box.problem ? [box.problem] : []),
		];
		if (pin && pin.channel !== channel) await stop(ctx, pin.channel);
		await updatePinbottom(guildId, channel, (p) => {
			p.message = box.text;
			p.mentions = setterMentions(ctx, box.text);
			if (box.design) p.design = box.design;
			else delete p.design;
			if (notYours) p.setterCantPost = true;
			else delete p.setterCantPost;
			if (chosenWait !== undefined) {
				if (chosenWait === DEFAULT_WAIT_SECONDS) delete p.waitSeconds;
				else p.waitSeconds = chosenWait;
			}
		});
		forgetLastPost(channel);
		// one with a problem isn't posted (repost.ts)
		await repost(ctx, channel).catch((e: unknown) =>
			log.warn("posting it at once failed", { err: e }),
		);
		const notes = [
			...(removed ? [ctx.t.pinbottom.panel.mentionsRemoved] : []),
			...(problems.length
				? [ctx.t.pinbottom.panel.kept(joinText(problems, " "))]
				: []),
		];
		return {
			state: await load(guildId),
			...(notes.length
				? { response: warning(joinText(notes, "\n")) }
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
	},
	args: {
		old: arg.textOnly(arg.words({})),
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
	order: 50,
	open: pinbottomPage,
	summary: pinbottomSummary,
};
