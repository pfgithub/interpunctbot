// One welcome or goodbye message as the panel (panel.ts) and Edit message
// (message-editor.ts) show it: its setting, the form that changes it, and saving it.

import { ChannelType } from "discord-api-types/v10";
import {
	type Catalog,
	type Ctx,
	type Design,
	designCode,
	designHint,
	labelled,
	MAX_MODAL_TEXT,
	modal,
	modalText,
	readBoxAsTyped,
	selectInput,
	setterMentions,
	storedDesign,
	textInput,
	isDesignCode,
	presserCantPostIn,
	type Text,
	unpostable,
	withoutUnsendable,
} from "../../framework";
import { loadMemberMessage, saveMemberMessage, type Which } from "./storage";
import { channelOf } from "./events";
import type { ChannelId, GuildId } from "../../../lib/snowflake";
import { type AllowedMentions } from "../../../lib/allowed-mentions";

import type { WelcomeMsg } from "./panel";
import { joinText, plainOf } from "../../framework";

/** One message as the panel shows it. */
export type Side = {
	channel: ChannelId | undefined;
	/** empty: off; with a design, its texts (for the summary and the pings) */
	message: string;
	/** a fancy message from the website */
	design?: Design;
	/** the mentions the message may ping, decided when it was last saved */
	mentions?: AllowedMentions;
	/** members it couldn't be posted for since it last was, and since when (ms) (storage.ts) */
	missed?: { count: number; since: number; refused?: true };
	/** whoever saved it last can't send messages in its channel (storage.ts) */
	setterCantPost?: true;
	/** turned off on the panel, its channel and text kept (storage.ts) */
	paused?: true;
};

/** A message is on when it has a channel and a message, and isn't turned off. */
export const isOn = (s: Side): boolean =>
	!!(s.channel && s.message) && !s.paused;

/** Whether it has what it needs to be on, so the panel can turn it off or on. */
export const canSwitch = (s: Side): boolean => !!(s.channel && s.message);

export const WHICH: Which[] = ["welcome", "goodbye"];

/** Each message's icon; its words are in the catalog (t.welcome.which). */
export const ICON = { welcome: "👋", goodbye: "🚪" } as const;

export async function save(guildId: GuildId, w: Which, s: Side): Promise<void> {
	await saveMemberMessage(
		guildId,
		w,
		s.channel || s.message
			? {
					message: s.message,
					...(s.channel ? { channel: s.channel } : {}),
					...(s.mentions ? { mentions: s.mentions } : {}),
					...(s.design ? { design: s.design } : {}),
					...(s.setterCantPost ? { setterCantPost: true } : {}),
				}
			: undefined,
	);
}

/** The welcome or goodbye form; its submit goes to the panel or to Edit message's route. */
export function form(
	t: Catalog,
	w: Which,
	s: Side,
	target: { on: WelcomeMsg } | { customId: string },
) {
	const words = t.welcome.which[w];
	const code = s.design ? designCode(s.design) : undefined;
	return modal<WelcomeMsg>({
		title: words.formTitle,
		items: [
			labelled({
				label: t.welcome.form.channel,
				description: t.welcome.form.channelDescription,
				key: "channel",
				input: selectInput({
					type: "channelSelect",
					channelTypes: [
						ChannelType.GuildText,
						ChannelType.GuildAnnouncement,
					],
					defaults: s.channel ? [s.channel] : [],
					required: false,
				}),
			}),
			labelled({
				label: t.welcome.form.message,
				description: t.welcome.form.messageDescription,
				key: "message",
				input: textInput({
					style: "paragraph",
					value: code ?? (s.message || words.start),
					required: false,
					maxLength: MAX_MODAL_TEXT,
				}),
			}),
			modalText(words.hint),
			modalText(
				designHint(
					t,
					// a design code that doesn't read: the editor starts anew
					s.message && !isDesignCode(s.message)
						? s.message
						: plainOf(words.start),
					s.design,
				),
			),
		],
		...target,
	});
}

/**
 * Why the message's text can't be posted as it is (a design code that doesn't read, or too
 * long), as a sentence; undefined if it can.
 */
export const textProblem = (t: Catalog, s: Side): Text | undefined =>
	unpostable(t, s.message, !!s.design);

/**
 * What the form says: the message to save as it was typed, and what to tell the presser
 * about it (mentions taken out, and what keeps it from being posted).
 */
export function readForm(ctx: Ctx): { side: Side; notes: Text[] } {
	// the channel menu's value; none chosen: the message is off
	const channel = ctx.input?.channels("channel")[0];
	const notYours = channel && presserCantPostIn(ctx, channel);
	let removed = false;
	const strip = (t: string) => {
		const vetted = withoutUnsendable(ctx, t, "all");
		removed ||= vetted.removed;
		return vetted.text;
	};
	// a design of pictures only still counts as written; a plain message is a message's
	// content (a design's texts have more room)
	const box = readBoxAsTyped(ctx.t, ctx.input?.text("message") ?? "", strip);
	const { text: message, design } = box;
	// saved as it is: what's missing shows in the panel
	const side: Side = {
		channel,
		message,
		...(design ? { design } : {}),
		...(message ? { mentions: setterMentions(ctx, message) } : {}),
		...(notYours ? { setterCantPost: true } : {}),
	};
	const problems = [
		...(notYours ? [ctx.t.framework.format.sentence(notYours)] : []),
		...(box.problem ? [box.problem] : []),
	];
	return {
		side,
		notes: [
			...(removed ? [ctx.t.welcome.form.mentionsRemoved] : []),
			...(problems.length
				? [ctx.t.welcome.form.kept(joinText(problems, " "))]
				: []),
		],
	};
}

export async function loadSide(
	ctx: Ctx,
	guildId: GuildId,
	w: Which,
): Promise<Side> {
	const m = await loadMemberMessage(guildId, w);
	if (!m) return { channel: undefined, message: "" };
	const design = storedDesign(m.design);
	return {
		channel: channelOf(m, ctx.guilds, guildId),
		message: m.message,
		...(m.mentions ? { mentions: m.mentions } : {}),
		...(design ? { design } : {}),
		...(m.missed ? { missed: m.missed } : {}),
		...(m.setterCantPost ? { setterCantPost: true } : {}),
		...(m.paused ? { paused: true } : {}),
	};
}
