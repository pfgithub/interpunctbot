// Who has been active lately, for ip!stats's "Serving about N users": the users a gateway
// event was about (sent or was mentioned in a message, reacted, used an interaction, joined
// or was updated) in the last ACTIVE_MS.

import {
	GatewayDispatchEvents as E,
	type GatewayDispatchPayload,
} from "discord-api-types/v10";

const ACTIVE_MS = 30 * 60 * 1000;
const PRUNE_MS = 10 * 60 * 1000;

/** user id → last time they were active (ms) */
const lastSeen = new Map<string, number>();

function seen(id: unknown): void {
	if (typeof id === "string") lastSeen.set(id, Date.now());
}

type UserRef = { id?: unknown } | null | undefined;
/** The fields of a gateway payload that noteActivity reads (all optional: payloads differ by event). */
type ActivityFields = {
	author?: UserRef;
	mentions?: unknown;
	interaction_metadata?: { user?: UserRef } | null;
	user_id?: unknown;
	member?: { user?: UserRef } | null;
	user?: UserRef;
	data?: { resolved?: { users?: Record<string, unknown> } } | null;
};

/** Marks the users a gateway event is about as active. */
export function noteActivity(packet: GatewayDispatchPayload): void {
	const d = packet.d as ActivityFields | null;
	if (!d || typeof d !== "object") return;
	switch (packet.t) {
		case E.MessageCreate:
		case E.MessageUpdate:
			seen(d.author?.id);
			if (Array.isArray(d.mentions))
				for (const m of d.mentions as UserRef[]) seen(m?.id);
			if (d.interaction_metadata?.user?.id)
				seen(d.interaction_metadata.user.id);
			break;
		case E.MessageReactionAdd:
		case E.MessageReactionRemove:
			seen(d.user_id);
			break;
		case E.InteractionCreate:
			seen(d.member?.user?.id ?? d.user?.id);
			if (d.data?.resolved?.users)
				for (const id of Object.keys(d.data.resolved.users)) seen(id);
			break;
		case E.GuildMemberAdd:
		case E.GuildMemberUpdate:
			seen(d.user?.id);
			break;
	}
}

function prune(now: number): void {
	for (const [id, t] of lastSeen)
		if (now - t >= ACTIVE_MS) lastSeen.delete(id);
}

/** Forgets users who are no longer active, every PRUNE_MS. */
export function startActiveUserPruning(): void {
	setInterval(() => prune(Date.now()), PRUNE_MS).unref();
}

/** How many users were active in the last ACTIVE_MS, and the bot itself. */
export function activeUserCount(botId: string | undefined): number {
	prune(Date.now());
	return (
		lastSeen.size + (botId !== undefined && !lastSeen.has(botId) ? 1 : 0)
	);
}
