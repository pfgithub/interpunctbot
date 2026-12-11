import * as Discord from "discord.js";
import * as d from "discord-api-types/v10";
import { core, guildState } from "../../bot";
import { safe } from "../../messages";
import Database, { type Event } from "../Database";
import { mentionsIn, withUsers } from "../mentions";
import { assertNever } from "../lib/errors";
import { countEvent } from "../usage";

function streplace(str: string, eplace: { [key: string]: string }) {
	const uids = new Map<string, string>();
	Object.keys(eplace).forEach((key) => {
		const uid = "!!!{{<>::}}" + Math.random().toString(36);
		uids.set(key, uid);
		str = str.split(key).join(uid);
	});
	Object.keys(eplace).forEach((key) => {
		// eslint-disable-next-line local/no-proto-key-lookup -- key is one of Object.keys(eplace)
		str = str.split(uids.get(key)!).join(eplace[key]);
	});
	return str;
}

/** src/mentions.ts's AllowedMentions as the API type (its "everyone" is the enum's value). */
function apiMentions(m: {
	parse: "everyone"[];
	users: string[];
	roles: string[];
}): d.APIAllowedMentions {
	return {
		parse: m.parse.map(() => d.AllowedMentionsTypes.Everyone),
		users: m.users,
		roles: m.roles,
	};
}

/** discord.js's member.displayName from a raw member: nickname, else global name, else username. */
function displayName(m: {
	nick?: string | null;
	user: { username: string; global_name?: string | null };
}): string {
	return m.nick ?? m.user.global_name ?? m.user.username;
}

/** The welcome message (`ip!messages set welcome`) for a member who joined. */
export async function welcomeOnJoin(
	db: Database,
	guildId: string,
	userId: string,
	name: string,
): Promise<void> {
	const events = await db.getEvents();
	if (events.userJoin) {
		await runEvent("welcome", events.userJoin, db, guildId, userId, {
			"{Mention}": `<@${userId}>`,
			"{Name}": safe(name),
		}); // should (usually) not error
	}
}

async function runEvent(
	which: "welcome" | "goodbye",
	event: Event,
	db: Database,
	guildId: string,
	member_id: string,
	vars: { [key: string]: string },
) {
	if (event.action === "none") {
		return;
	} else if (event.action === "message") {
		let channel = event.channel;
		if (channel === "{SystemMessagesChannel}") {
			const systemChannel = guildState.systemChannel(guildId);
			if (!systemChannel)
				return await db.addError(
					"/errors/ipscript/system-channel-not-set",
					"unused",
				);
			channel = systemChannel;
		}
		// our own guild state (src/transport/guilds.ts), not discord.js's channel cache
		const channelType =
			guildState.channelGuild(channel) === guildId
				? guildState.channelType(channel)
				: undefined;
		if (channelType === undefined) {
			return await db.addError(
				"/errors/ipscript/channel-id-not-found",
				"",
			);
		}
		if (channelType !== (Discord.ChannelType.GuildText as number)) {
			return await db.addError(
				"/errors/ipscript/channel-not-text-channel",
				"",
			);
		}
		await core.api.channels.createMessage(channel, {
			content: streplace(event.message, vars),
			// what the setter could ping, decided when it was set (older configs:
			// the text had its mentions stripped at set time unless the setter had
			// Mention Everyone); {Mention} pings the member
			allowed_mentions: apiMentions(
				withUsers(
					event.mentions ?? mentionsIn(event.message),
					event.message.includes("{Mention}") ? [member_id] : [],
				),
			),
		});
		countEvent("member_message", which, guildId);
		return;
	} else {
		return assertNever(event);
	}
}

/** A member left or was removed (raw GUILD_MEMBER_REMOVE): the goodbye message. */
export async function goodbyeOnLeave(
	data: d.GatewayGuildMemberRemoveDispatchData,
): Promise<void> {
	if (!guildState.has(data.guild_id)) return;
	const db = new Database(data.guild_id);
	const events = await db.getEvents();
	if (events.userLeave) {
		// the event has the user, not the member: {Name} is their global name or username
		await runEvent(
			"goodbye",
			events.userLeave,
			db,
			data.guild_id,
			data.user.id,
			{
				"{Mention}": `<@${data.user.id}>`,
				"{Name}": safe(data.user.global_name ?? data.user.username),
			},
		); // should (usually) not error
	}
}

export { displayName };
