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
	readBox,
	selectInput,
	setterMentions,
	storedDesign,
	textInput,
	presserCantPostIn,
	tooLongToPost,
	type Text,
	userMarkdown,
	withoutUnsendable,
} from "../../framework";
import { loadMemberMessage, saveMemberMessage, type Which } from "./storage";
import { channelOf } from "./events";
import type { ChannelId, GuildId } from "../../../lib/snowflake";
import { type AllowedMentions } from "../../../lib/allowed-mentions";

import type { WelcomeMsg } from "./panel";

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
};

/** A message is on when it has a channel and a message. */
export const isOn = (s: Side): boolean => !!(s.channel && s.message);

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
		// whatever is submitted is saved: nothing to keep editing
		keepDraft: false,
		items: [
			labelled({
				label: t.welcome.form.channel,
				description: t.welcome.form.channelDescription,
				key: "channel",
				input: selectInput({
					type: "channelSelect",
					channelTypes: [ChannelType.GuildText],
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
			// the framework's hint, which is markdown
			modalText(
				userMarkdown(designHint(s.message || words.start, s.design)),
			),
		],
		...target,
	});
}

/** What the form says: the message to save, or why it can't be. */
export function readForm(
	ctx: Ctx,
): { side: Side; note?: Text } | { problem: Text } {
	// the channel menu's value; none chosen: the message is off
	const channel = ctx.input?.channels("channel")[0];
	const notYours = channel && presserCantPostIn(ctx, channel);
	// presserCantPostIn's, readBox's and tooLongToPost's sentences are the framework's
	// markdown
	if (notYours)
		return { problem: ctx.t.welcome.form.cantPost(userMarkdown(notYours)) };
	let note: Text | undefined;
	const strip = (t: string) => {
		const vetted = withoutUnsendable(ctx, t, "all");
		if (vetted.removed) note = ctx.t.welcome.form.mentionsRemoved;
		return vetted.text;
	};
	// a design of pictures only still counts as written
	const box = readBox(ctx.input?.text("message") ?? "", strip);
	if ("problem" in box) return { problem: userMarkdown(box.problem) };
	const { text: message, design } = box;
	// a plain message is a message's content (a design's texts have more room)
	const tooLong = design ? undefined : tooLongToPost(message);
	if (tooLong) return { problem: userMarkdown(tooLong) };
	// saved as it is: what's missing shows in the panel
	const side: Side = {
		channel,
		message,
		...(design ? { design } : {}),
		...(message ? { mentions: setterMentions(ctx, message) } : {}),
	};
	return note ? { side, note } : { side };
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
	};
}
