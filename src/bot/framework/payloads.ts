// The gateway payloads feature hooks and collectors get, with their ids branded
// (src/lib/snowflake.ts): the framework brands them once where they arrive (framework.ts,
// collectors), so a hook never casts an id. Only the ids hooks read are branded; the rest
// of each payload is Discord's.

import type * as d from "discord-api-types/v10";
import type {
	ChannelId,
	GuildId,
	MessageId,
	RoleId,
	UserId,
} from "../../lib/snowflake";

/** A user with a branded id. */
type User<U extends { id: string }> = Omit<U, "id"> & { id: UserId };
/** A member with branded roles (and, when it has one, a branded user). */
type Member<M extends { roles: string[] }> = Omit<M, "roles" | "user"> & {
	roles: RoleId[];
} & (M extends { user: d.APIUser } ? { user: User<d.APIUser> } : unknown);

/** MESSAGE_CREATE */
export type MessagePayload = Omit<
	d.GatewayMessageCreateDispatchData,
	"id" | "channel_id" | "guild_id" | "author" | "member"
> & {
	id: MessageId;
	channel_id: ChannelId;
	guild_id?: GuildId;
	author: User<d.APIUser>;
	member?: Member<NonNullable<d.GatewayMessageCreateDispatchData["member"]>>;
};

/** MESSAGE_REACTION_ADD */
export type ReactionPayload = Omit<
	d.GatewayMessageReactionAddDispatchData,
	| "user_id"
	| "channel_id"
	| "message_id"
	| "guild_id"
	| "member"
	| "message_author_id"
> & {
	user_id: UserId;
	message_author_id?: UserId;
	channel_id: ChannelId;
	message_id: MessageId;
	guild_id?: GuildId;
	member?: Member<d.APIGuildMember>;
};

/** MESSAGE_REACTION_REMOVE: no member (Discord sends none) */
export type ReactionRemovePayload = Omit<
	d.GatewayMessageReactionRemoveDispatchData,
	"user_id" | "channel_id" | "message_id" | "guild_id"
> & {
	user_id: UserId;
	channel_id: ChannelId;
	message_id: MessageId;
	guild_id?: GuildId;
};

/** GUILD_MEMBER_ADD */
export type MemberAddPayload = Member<
	Omit<d.GatewayGuildMemberAddDispatchData, "guild_id">
> & { guild_id: GuildId };

/** GUILD_MEMBER_REMOVE: `user`, not a member (they're gone) */
export type MemberRemovePayload = Omit<
	d.GatewayGuildMemberRemoveDispatchData,
	"guild_id" | "user"
> & { guild_id: GuildId; user: User<d.APIUser> };

// Discord's ids are snowflakes of the kind each field names: branding is a cast.
export const branded = {
	message: (m: d.GatewayMessageCreateDispatchData) =>
		m as unknown as MessagePayload,
	reaction: (r: d.GatewayMessageReactionAddDispatchData) =>
		r as unknown as ReactionPayload,
	reactionRemove: (r: d.GatewayMessageReactionRemoveDispatchData) =>
		r as unknown as ReactionRemovePayload,
	memberAdd: (m: d.GatewayGuildMemberAddDispatchData) =>
		m as unknown as MemberAddPayload,
	memberRemove: (m: d.GatewayGuildMemberRemoveDispatchData) =>
		m as unknown as MemberRemovePayload,
};
