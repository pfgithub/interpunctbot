// One welcome or goodbye message as the panel (panel.ts) and Edit message
// (message-editor.ts) show it: its setting, the form that changes it, and saving it.

import { ChannelType } from "discord-api-types/v10";
import {
	type Ctx,
	type Design,
	designCode,
	designHint,
	labelled,
	MAX_MODAL_TEXT,
	modal,
	modalText,
	raw,
	readBox,
	selectInput,
	setterMentions,
	storedDesign,
	textInput,
	presserCantPostIn,
	tooLongToPost,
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

export const WORDS = {
	welcome: {
		title: "Welcome",
		icon: "👋",
		when: "joins",
		joined: "joined",
		member: "the new member",
		start: "Welcome {Mention}!",
	},
	goodbye: {
		title: "Goodbye",
		icon: "🚪",
		when: "leaves",
		joined: "left",
		member: "the member who left",
		start: "{Name} left the server.",
	},
} as const;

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
	w: Which,
	s: Side,
	target: { on: WelcomeMsg } | { customId: string },
) {
	const words = WORDS[w];
	const code = s.design ? designCode(s.design) : undefined;
	return modal<WelcomeMsg>({
		title: `${words.title} message`,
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
				description:
					"Text, or a design code from the website. Empty: off.",
				key: "message",
				input: textInput({
					style: "paragraph",
					value: code ?? (s.message || words.start),
					required: false,
					maxLength: MAX_MODAL_TEXT,
				}),
			}),
			modalText(
				raw(
					`-# \`{Mention}\` mentions ${words.member}${w === "welcome" ? " (it pings only them)" : ""} and \`{Name}\` is their name. Markdown and several lines work. For a mention or a custom emoji: send it in any channel, **Copy Text** from its menu, and paste it here.`,
				),
			),
			modalText(raw(designHint(s.message || words.start, s.design))),
		],
		...target,
	});
}

/** What the form says: the message to save, or why it can't be. */
export function readForm(
	ctx: Ctx,
): { side: Side; note?: string } | { problem: string } {
	// the channel menu's value; none chosen: the message is off
	const channel = ctx.input?.channels("channel")[0];
	const notYours = channel && presserCantPostIn(ctx, channel);
	if (notYours) return { problem: notYours + "." };
	let note: string | undefined;
	const strip = (t: string) => {
		const vetted = withoutUnsendable(ctx, t, "all");
		if (vetted.removed)
			note =
				"Other mentions were removed: only someone with **Mention Everyone** can put @everyone, @here, members or roles in it.";
		return vetted.text;
	};
	// a design of pictures only still counts as written
	const box = readBox(ctx.input?.text("message") ?? "", strip);
	if ("problem" in box) return { problem: box.problem };
	const { text: message, design } = box;
	// a plain message is a message's content (a design's texts have more room)
	const tooLong = design ? undefined : tooLongToPost(message);
	if (tooLong) return { problem: tooLong };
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
