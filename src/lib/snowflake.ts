/** Discord's epoch (2015-01-01): the zero of a snowflake's timestamp. */
const DISCORD_EPOCH = 1420070400000;

/** When a snowflake (a message's or an interaction's id) was made, in ms since 1970. */
export function snowflakeTime(id: string): number {
	return Number(BigInt(id) >> 22n) + DISCORD_EPOCH;
}

/**
 * Whether `v` is an id as Discord writes it: digits, no leading zero, at most 20 (so a
 * test's "0" isn't one). The one check for ids from outside: the edge's routes and gateway
 * payloads, the ids in the bot's own custom_ids, stored server ids.
 */
export function isSnowflake(v: unknown): v is string {
	return typeof v === "string" && /^[1-9]\d{0,19}$/.test(v);
}

/** The gateway shard a guild is on, of `shardCount` shards (Discord's rule). */
export function shardOfGuild(guildId: string, shardCount: number): number {
	return Number((BigInt(guildId) >> 22n) % BigInt(shardCount));
}

/**
 * A Discord id of one kind: a string the type system keeps apart from other kinds, so a
 * channel id can't be passed where a guild id goes. Branded where ids enter (the ctx,
 * argument parsers, stored-JSON checks); everything else passes them on.
 */
type Snowflake<K extends string> = string & { readonly __snowflake: K };
export type GuildId = Snowflake<"guild">;
export type ChannelId = Snowflake<"channel">;
export type UserId = Snowflake<"user">;
export type RoleId = Snowflake<"role">;
export type MessageId = Snowflake<"message">;

/** A server's @everyone role: its id is the server's. */
export function everyoneRole(guildId: GuildId): RoleId {
	return guildId as string as RoleId;
}
