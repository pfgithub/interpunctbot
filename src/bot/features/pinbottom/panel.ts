// The /settings page for messages pinned at the bottom of a channel (and `/pinbottom`,
// `ip!pinbottom`): each channel's message as a card with its wait between copies, Edit and
// Stop, 4 to a page, and Keep a message at the bottom. The form takes the channel, the text
// or a design code from the website, and the wait between copies.
// Saving posts the message at once (no waiting for the next message), and Stop deletes the
// copy posted last; Undo on the next press keeps the message again and posts it. What can't be posted (a text too long or a design code that doesn't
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
	cardList,
	channelMention,
	command,
	type Command,
	type ItemCard,
	jumpPage,
	section,
	type Update,
	userPlain,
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
	type Pinbottom,
} from "./storage";
import { optional } from "../../../lib/optional";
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
/** A channel's settings as Stop found them, for Undo. */
type Stopped = { channel: ChannelId; pin: Pinbottom };
type State = {
	pins: Pin[];
	/** the page shown, from 1 (none in a state stored before the list paged: 1) */
	page?: number;
	/** the message stopped last, until the next press */
	stopped?: Stopped;
};
type Msg =
	| { t: "add" }
	| { t: "edit"; i: number }
	| { t: "stop"; i: number }
	| { t: "settings" }
	| { t: "page"; to: number }
	/** the jump menu; `value` is what was chosen (cardList) */
	| { t: "jump"; value?: string }
	| { t: "undo" };

/** Each press's tag in its custom_id; posted panels keep theirs, so they don't change. */
const TAG = {
	add: "a",
	edit: "e",
	stop: "s",
	settings: "b",
	page: "p",
	jump: "j",
	undo: "z",
} as const;

/**
 * Cards per page: a card is 6 components, and the page has room for 4 with its heading, the
 * Undo line, the jump menu, the page row and Add (a message holds at most 40).
 */
const PAGE_SIZE = 4;

async function load(
	guildId: string,
	more: Pick<State, "page" | "stopped"> = {},
): Promise<State> {
	return {
		...more,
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

/** A channel's card: its message, its wait, what keeps it from being posted; Edit and Stop. */
function pinCard(ctx: Ctx, p: Pin, i: number): ItemCard<Msg> {
	const words = ctx.t.pinbottom.panel;
	const problem = problemOf(ctx, p);
	const pin = words.pin(
		channelMention(p.channel),
		p.design !== undefined,
		// the server's own text, quoted
		userMarkdown(preview(p.message)),
		ctx.t.framework.format.duration(p.waitSeconds * 1000),
	);
	return {
		// the problem in the same text: a card has room for 6 components
		text: problem ? words.notPosted(pin, problem) : pin,
		state: problem ? "warning" : "on",
		accessory: button({ label: words.edit, on: { t: "edit", i } }),
		more: [
			row<Msg>(
				button({
					label: words.stop,
					style: "secondary",
					on: { t: "stop", i },
				}),
			),
		],
	};
}

function render(state: State, ctx: Ctx) {
	const words = ctx.t.pinbottom.panel;
	const list = cardList<Pin, Msg>(ctx.t, {
		items: state.pins,
		page: state.page ?? 1,
		size: PAGE_SIZE,
		card: (p, i) => pinCard(ctx, p, i),
		pageTo: (to) => ({ t: "page", to }),
		jump: {
			placeholder: words.jump,
			label: (p) => channelLabel(ctx, p.channel),
			on: { t: "jump" },
		},
		empty: { things: words.things },
	});
	return layout<Msg>([
		...areaHeader<Msg>(
			ctx.t,
			pinbottomArea,
			{ t: "settings" },
			words.about,
		),
		...(state.stopped
			? [
					section<Msg>(
						words.stopped(channelMention(state.stopped.channel)),
						button({
							label: words.undo,
							emoji: "↩️",
							on: { t: "undo" },
						}),
					),
				]
			: []),
		...list.blocks,
		row<Msg>(
			button({
				label: words.add,
				emoji: "📌",
				style: "primary",
				on: { t: "add" },
			}),
		),
	]);
}

/** A channel's name for the jump menu: "#rules", or its id if it's gone. */
function channelLabel(ctx: Ctx, id: ChannelId): Plain {
	const name = ctx.guilds.channel(id)?.name;
	return userPlain(name === undefined ? id : `#${name}`);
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

/**
 * Stops the channel's message and deletes the copy posted last, if there is one; what was
 * stopped, for Undo (undefined if nothing was kept there).
 */
async function stop(
	ctx: GuildCtx,
	channelId: ChannelId,
): Promise<Stopped | undefined> {
	const was = await updatePinbottom(ctx.guild.id, channelId, (p) => {
		const { lastCopy: _, ...kept } = p;
		const last = p.lastCopy;
		delete p.message;
		delete p.mentions;
		delete p.design;
		delete p.waitSeconds;
		delete p.lastCopy;
		delete p.setterCantPost;
		return { last, kept };
	});
	forgetLastPost(channelId);
	// it's stopped all the same
	if (was.last) await deleteCopy(ctx, channelId, was.last, "the last copy");
	return was.kept.message ? { channel: channelId, pin: was.kept } : undefined;
}

/**
 * Undo: the message stopped last is kept again and posted, unless the channel has another
 * message now.
 */
async function undoStop(
	ctx: GuildCtx,
	stopped: Stopped,
	page: number | undefined,
): Promise<Update<State, Msg>> {
	const back = await updatePinbottom(ctx.guild.id, stopped.channel, (p) => {
		if (p.message) return false;
		Object.assign(p, stopped.pin);
		return true;
	});
	if (back) {
		forgetLastPost(stopped.channel);
		// one with a problem isn't posted (repost.ts)
		await repost(ctx, stopped.channel).catch((e: unknown) =>
			log.warn("posting it again failed", { err: e }),
		);
	}
	const state = await load(ctx.guild.id, { page });
	return back
		? { state }
		: {
				state,
				response: warning(
					ctx.t.pinbottom.panel.undoTaken(
						channelMention(stopped.channel),
					),
				),
			};
}

export const pinbottomPanel = element<State, Msg, InServer>({
	kind: "PINBOTTOM",
	home: (ctx) => load(ctx.guild.id),
	openedBy: { slash: "pinbottom", text: "pinbottom" },
	requires: manageServer,
	encode(msg) {
		switch (msg.t) {
			case "edit":
			case "stop":
				return [TAG[msg.t], String(msg.i)];
			case "page":
				return [TAG.page, String(msg.to)];
			default:
				return [TAG[msg.t]];
		}
	},
	decode([tag, i]) {
		if (tag === TAG.add) return { t: "add" };
		if (tag === TAG.undo) return { t: "undo" };
		// the menu's choice comes after its tag
		if (tag === TAG.jump) return { t: "jump", ...optional("value", i) };
		// a panel posted before settings had its own tag sent "s" alone
		if (tag === TAG.settings || (tag === TAG.stop && i === undefined))
			return { t: "settings" };
		const n = Number(i);
		if (!Number.isInteger(n) || n < 0) return undefined;
		if (tag === TAG.edit) return { t: "edit", i: n };
		if (tag === TAG.stop) return { t: "stop", i: n };
		if (tag === TAG.page && n >= 1) return { t: "page", to: n };
		return undefined;
	},
	render,
	async update(state, msg, ctx) {
		const guildId = ctx.guild.id;
		// Undo is for the press right after Stop
		const page = state.page;
		switch (msg.t) {
			case "settings":
				return { response: await openSettings(ctx) };
			case "page":
				return { state: await load(guildId, { page: msg.to }) };
			case "jump":
				return {
					state: await load(guildId, {
						page: jumpPage(msg.value, PAGE_SIZE) ?? page,
					}),
				};
			case "undo":
				return state.stopped
					? await undoStop(ctx, state.stopped, page)
					: {};
			default:
				break;
		}
		const pin = msg.t === "add" ? undefined : state.pins[msg.i];
		// an index this message doesn't list: the page as it is now
		if (msg.t !== "add" && !pin)
			return { state: await load(guildId, { page }) };
		if (msg.t === "stop") {
			const stopped = pin ? await stop(ctx, pin.channel) : undefined;
			return {
				state: await load(guildId, {
					page,
					...(stopped ? { stopped } : {}),
				}),
			};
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
			state: await load(guildId, { page }),
			...(notes.length
				? { response: warning(joinText(notes, "\n")) }
				: {}),
		};
	},
});

export const pinbottomCommand: Command = command({
	name: "pinbottom",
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

/** How many channels have a message, and how many of them aren't posted (⚠️: the hub's Needs fixing). */
async function pinbottomSummary(ctx: GuildCtx): Promise<Plain> {
	const { pins } = await load(ctx.guild.id);
	const area = ctx.t.pinbottom.area;
	if (!pins.length) return area.none;
	const failing = pins.filter((p) => problemOf(ctx, p)).length;
	return failing
		? area.summaryFailing(pins.length, failing)
		: area.summary(pins.length);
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
