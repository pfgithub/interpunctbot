// Branded ids (src/lib/snowflake.ts) from a test's literal ids: the bot brands ids where
// they enter from Discord or the database, and a test stands in for both.

import type {
	ChannelId,
	GuildId,
	MessageId,
	RoleId,
	UserId,
} from "../../../src/lib/snowflake";

export const asGuildId = (id: string): GuildId => id as GuildId;
export const asChannelId = (id: string): ChannelId => id as ChannelId;
export const asUserId = (id: string): UserId => id as UserId;
export const asRoleId = (id: string): RoleId => id as RoleId;
export const asMessageId = (id: string): MessageId => id as MessageId;
