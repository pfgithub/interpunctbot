// The gateway payloads a bot process may have the edge send for it (src/edge/gateway.ts):
// presence updates (op 3, and the presence the shards identify with) and member requests
// (op 8). They come from another process, so every field is checked, and only the fields
// Discord documents are passed on: a check returns the payload to send, or why it refused.

import {
	ActivityType,
	PresenceUpdateStatus,
	type GatewayActivityUpdateData,
	type GatewayPresenceUpdateData,
	type GatewayRequestGuildMembersData,
} from "discord-api-types/v10";
import { isRecord } from "../lib/is-record";
import { isSnowflake } from "../lib/snowflake";

export type Checked<T> = { ok: true; value: T } | { ok: false; reason: string };

const STATUSES = new Set<unknown>(Object.values(PresenceUpdateStatus));
/** Discord's activity types */
const ACTIVITY_TYPES = new Set<unknown>([
	ActivityType.Playing,
	ActivityType.Streaming,
	ActivityType.Listening,
	ActivityType.Watching,
	ActivityType.Custom,
	ActivityType.Competing,
]);
const MAX_ACTIVITIES = 1;
const MAX_TEXT = 128;
const MAX_URL = 512;
const MAX_MEMBER_QUERY = 100;
const MAX_USER_IDS = 100;
/** A query's most members (Discord's 0, with an empty query, is all of them) */
const MAX_MEMBER_LIMIT = 100;
const MAX_NONCE = 32;

const refuse = (reason: string): { ok: false; reason: string } => ({
	ok: false,
	reason,
});

/** A presence update's `d` (op 3), or the presence the shards identify with. */
export function checkPresence(d: unknown): Checked<GatewayPresenceUpdateData> {
	if (!isRecord(d)) return refuse("presence: not an object");
	if (!(d.since == null || isNonNegativeInteger(d.since)))
		return refuse("presence: bad since");
	if (!isStatus(d.status)) return refuse("presence: bad status");
	if (typeof d.afk !== "boolean") return refuse("presence: bad afk");
	if (!Array.isArray(d.activities) || d.activities.length > MAX_ACTIVITIES)
		return refuse("presence: bad activities");
	const activities: GatewayActivityUpdateData[] = [];
	for (const a of d.activities as unknown[]) {
		const activity = checkActivity(a);
		if (!activity.ok) return activity;
		activities.push(activity.value);
	}
	return {
		ok: true,
		value: {
			since: d.since ?? null,
			status: d.status,
			afk: d.afk,
			activities,
		},
	};
}

function checkActivity(a: unknown): Checked<GatewayActivityUpdateData> {
	if (!isRecord(a)) return refuse("presence: activity not an object");
	if (!isText(a.name, MAX_TEXT)) return refuse("presence: bad activity name");
	if (!isActivityType(a.type)) return refuse("presence: bad activity type");
	if (
		a.url != null &&
		!(isText(a.url, MAX_URL) && a.url.startsWith("https://"))
	)
		return refuse("presence: bad activity url");
	if (a.state !== undefined && !isText(a.state, MAX_TEXT))
		return refuse("presence: bad activity state");
	return {
		ok: true,
		value: {
			name: a.name,
			type: a.type,
			...(a.url == null ? {} : { url: a.url }),
			...(a.state === undefined ? {} : { state: a.state }),
		},
	};
}

/** A member request's `d` (op 8). */
export function checkMemberRequest(
	d: unknown,
): Checked<GatewayRequestGuildMembersData> {
	if (!isRecord(d)) return refuse("member request: not an object");
	if (!isSnowflake(d.guild_id)) return refuse("member request: bad guild_id");
	if (d.presences !== undefined && typeof d.presences !== "boolean")
		return refuse("member request: bad presences");
	if (d.nonce !== undefined && !isText(d.nonce, MAX_NONCE))
		return refuse("member request: bad nonce");
	const common = {
		guild_id: d.guild_id,
		...(d.presences === undefined ? {} : { presences: d.presences }),
		...(d.nonce === undefined ? {} : { nonce: d.nonce }),
	};
	// either a query with a limit, or user ids
	if (d.user_ids !== undefined) {
		const ids: unknown[] = Array.isArray(d.user_ids)
			? d.user_ids
			: [d.user_ids];
		if (
			ids.length === 0 ||
			ids.length > MAX_USER_IDS ||
			!ids.every(isSnowflake) ||
			d.query !== undefined
		)
			return refuse("member request: bad user_ids");
		return {
			ok: true,
			value: { ...common, user_ids: ids },
		};
	}
	if (typeof d.query !== "string" || d.query.length > MAX_MEMBER_QUERY)
		return refuse("member request: bad query");
	if (!(isNonNegativeInteger(d.limit) && d.limit <= MAX_MEMBER_LIMIT))
		return refuse("member request: bad limit");
	return { ok: true, value: { ...common, query: d.query, limit: d.limit } };
}

function isStatus(v: unknown): v is PresenceUpdateStatus {
	return STATUSES.has(v);
}
function isActivityType(v: unknown): v is ActivityType {
	return ACTIVITY_TYPES.has(v);
}
function isText(v: unknown, max: number): v is string {
	return typeof v === "string" && v.length > 0 && v.length <= max;
}
function isNonNegativeInteger(v: unknown): v is number {
	return typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
}
