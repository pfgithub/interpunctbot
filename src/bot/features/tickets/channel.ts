// A ticket's state is its channel; the bot keeps none of its own. The name is
// ticket-<creator id>, and closing-ticket-… once it's closed. The topic starts with a mark
// (~ nobody wrote yet, + the creator wrote, × closing) and mentions the creator, and the
// ticket's post in the transcripts forum when it has one. This file
// is the one that spells those names and marks.

import type { ChannelId, UserId } from "../../../lib/snowflake";
import { joinPlain, type Catalog, type Plain } from "../../framework";
import { keysOf } from "../../../lib/safekeys";
import type { TicketConfig } from "./storage";

const OPEN = "ticket-";
const CLOSING = "closing-";

/** The name of `userId`'s ticket channel. */
export const ticketName = (userId: string): string => OPEN + userId;

/** Whether a channel with this name is a ticket (open or closing). */
const isTicketName = (name: string): boolean =>
	name.startsWith(OPEN) || name.startsWith(CLOSING);

export const isClosingName = (name: string): boolean =>
	name.startsWith(CLOSING);

/** A ticket channel's name once it's closed. */
export const closingName = (name: string): string => CLOSING + name;

/** A closing ticket channel's name once it's reopened. */
export const reopenedName = (name: string): string =>
	isClosingName(name) ? name.slice(CLOSING.length) : name;

/** Whether `channel` is a ticket of this server: in its ticket category, named as one. */
export function isTicketChannel(
	config: TicketConfig,
	channel: { categoryId?: string; name?: string } | undefined,
): boolean {
	return (
		config.category !== undefined &&
		channel?.categoryId === config.category &&
		isTicketName(channel.name ?? "")
	);
}

const MARKS = { unwritten: "~", written: "+", closing: "×" } as const;
export type TopicMark = keyof typeof MARKS;

/**
 * A new ticket's topic, in `t`'s words (the server's): its mark, then whose it is, and its
 * post in the transcripts forum, if it has one.
 */
export const ticketTopic = (
	t: Catalog,
	creatorId: string,
	mark: TopicMark,
	post?: ChannelId,
): Plain =>
	joinPlain(
		[
			MARKS[mark],
			post
				? t.tickets.topicWithPost(`<@${creatorId}>`, `<#${post}>`)
				: t.tickets.topic(`<@${creatorId}>`),
		],
		" ",
	);

/** The topic's mark; undefined for a topic without one (a channel made by hand). */
export function topicMark(topic: string | undefined): TopicMark | undefined {
	const first = topic?.[0];
	return keysOf(MARKS).find((k) => MARKS[k] === first);
}

/** `topic` with its mark changed to `mark`; a topic without a mark stays as it is. */
export function withMark(topic: string, mark: TopicMark): string {
	return topicMark(topic) === undefined
		? topic
		: MARKS[mark] + topic.slice(1);
}

/** The ticket's post in the transcripts forum, from its topic; undefined if it has none. */
export function topicPost(topic: string | undefined): ChannelId | undefined {
	// digits from the channel mention the bot wrote there
	return /<#([0-9]+?)>/.exec(topic ?? "")?.[1] as ChannelId | undefined;
}

/** The ticket's creator, from its topic; undefined if the topic names no one. */
export function topicOwner(topic: string | undefined): UserId | undefined {
	// digits from the mention the bot wrote there
	return /<@!?([0-9]+?)>/.exec(topic ?? "")?.[1] as UserId | undefined;
}
