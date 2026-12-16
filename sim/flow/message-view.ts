// What the demo and the flows see of the fake Discord's messages: a message as the page
// shows it (ViewMessage), and the names of everything a message can mention.

import { MessageType } from "discord-api-types/v10";
import type { FakeDiscord, FakeMessage, FakeName } from "../fake-discord.ts";
import type { Component, NameKind, Names, ViewMessage } from "./view.ts";

/** The fake's kinds of names (FakeName) as messages name them; a guild isn't one. */
const NAME_KINDS = new Map<FakeName["kind"], NameKind>([
	["user", "user"],
	["channel", "channel"],
	["dm", "channel"],
	["role", "role"],
	["emoji", "emoji"],
]);

/** Names of everything with an id, for messageTranscript. */
export function messageNames(discord: FakeDiscord): Names {
	const names: Names = {};
	for (const [id, n] of discord.names) {
		const kind = NAME_KINDS.get(n.kind);
		if (!kind) continue; // a guild: messages never name one
		const name = n.name;
		names[id] = {
			kind,
			name:
				kind === "user" && name === "bot"
					? discord.botUser.username
					: name,
		};
	}
	return names;
}

/** What the demo shows of a message. */
export function viewMessage(d: FakeDiscord, m: FakeMessage): ViewMessage {
	const nameOf = (id: string, fallback: string) => {
		if (id === d.botUser.id) return d.botUser.username;
		const n = d.names.get(id);
		return n?.kind === "user" ? n.name : fallback;
	};
	const meta = m.interaction_metadata as
		| {
				user: { id: string };
				name?: string;
				interacted_message_id?: string;
		  }
		| undefined;
	// a reply, or (as Discord shows it) the answer to a component on a message
	const refId =
		m.type === MessageType.Reply
			? (m.message_reference as { message_id: string } | undefined)
					?.message_id
			: meta?.interacted_message_id;
	const replied = refId ? d.messages.get(refId) : undefined;
	const pings = d.pingsOf(m);
	const replyView = (r: FakeMessage | undefined): ViewMessage["reply"] =>
		r && !r.deleted
			? {
					author: nameOf(r.author.id, r.author.username),
					bot: !!r.author.bot,
					content: r.content,
					ping: pings.users.includes(r.author.id),
				}
			: { deleted: true };
	return {
		id: m.id,
		channelId: m.channel_id,
		author: {
			id: m.author.id,
			name: nameOf(m.author.id, m.author.username),
			bot: !!m.author.bot,
		},
		content: m.content,
		embeds: m.embeds as ViewMessage["embeds"],
		components: m.components as Component[],
		attachments: m.attachments,
		...(m.poll ? { poll: m.poll as ViewMessage["poll"] } : {}),
		flags: m.flags,
		reactions: m.reactions.map((r) => {
			const custom = /^(\w+):\d+$/.exec(r.emoji);
			return {
				emoji: custom ? `:${custom[1]}:` : r.emoji,
				count: r.user_ids.length,
				users: r.user_ids.map((id) => nameOf(id, id)),
			};
		}),
		edited: m.edited_timestamp != null,
		...(d.ephemeralFor.has(m.id)
			? { ephemeralFor: d.ephemeralFor.get(m.id) }
			: {}),
		...(meta
			? {
					interaction: {
						user: nameOf(meta.user.id, "someone"),
						...(meta.name ? { name: meta.name } : {}),
					},
				}
			: {}),
		...(refId ? { reply: replyView(replied) } : {}),
		pings,
		timestamp: m.timestamp,
		type: m.type,
	};
}
