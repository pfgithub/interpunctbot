import { mentionsIn, mentionsSetterCanSend } from "../mentions";
import * as Discord from "discord.js";
import Info from "../Info";
import * as nr from "../NewRouter";
import { stripMentions } from "../lib/text";
import { cannotSendIn } from "./welcome";

const lastUpdatedTimesCache: { [key: string]: number | undefined } = {};
export async function sendPinBottom(
	info: Info,
	chid: Discord.Snowflake,
	from_timeout = false,
): Promise<void> {
	if (!info.db) return;
	const db = info.db;
	const client = info.message.client;

	const chopts = await db.getChannelOptions(); // should be instant hopefully. might cause race conditions sometimes. this is a very well coded and robust bot.
	// eslint-disable-next-line local/no-proto-key-lookup -- chid is a channel snowflake
	const topts = chopts[chid];
	if (!topts) return;
	if (!topts.pinBottom) return;

	// eslint-disable-next-line local/no-proto-key-lookup -- chid is a channel snowflake
	const lastSentTime = lastUpdatedTimesCache[chid];
	if (lastSentTime && lastSentTime > Date.now() - 1000 * 5) {
		if (!from_timeout)
			setTimeout(() => {
				sendPinBottom(info, chid, true).catch((e) =>
					console.log("sendpinbottom error", e),
				);
			}, 1000 * 5);
		return;
	}
	lastUpdatedTimesCache[chid] = new Date().getTime();
	const chanl = client.channels.resolve(chid)! as Discord.TextChannel;
	if (!chanl) return; // f
	const newSentMessage = await chanl.send({
		content: topts.pinBottom,
		// intended: what the setter could ping (decided when it was set); older
		// configs: the text was mention-stripped at set time unless the setter
		// had Mention Everyone, so whatever mentions it still has
		allowedMentions: topts.pinBottomMentions ?? mentionsIn(topts.pinBottom),
	});
	if (topts.lastestPinBottom) {
		try {
			await (await chanl.messages.fetch(topts.lastestPinBottom)).delete();
		} catch (e) {
			// f. catch this to make sure latestPinBottom gets updated.
		}
	}
	topts.lastestPinBottom = newSentMessage.id;
	await db.setChannelOptions(chopts); // might cause race conditions if a user is updating the pinbottom setting at the same time. fun:). this is why it would be better to have this in a seperate db table and have it update a seperate column for channel latestpinbottom.
}

nr.globalCommand(
	"/help/channels/pinbottom",
	"pinbottom",
	{
		usage: "pinbottom {Required|{Channel|channel}} {Required|message...}",
		description:
			"{Interpunct} will send a message and make sure it always stays near the bottom of the channel",
		extendedDescription:
			"Use {Command|pinbottom {Channel|channel}} to unpin.",
		examples: [],
		perms: { runner: ["manage_bot"] },
	},
	nr.list(nr.a.channel(), ...nr.a.words()),
	async ([channel, message], info) => {
		if (!info.db) {
			return await info.docs("/errors/pms", "error");
		}
		const theyCanMention =
			info.message.member!.permissions.has("MentionEveryone");

		if (!theyCanMention) {
			const nmsg = stripMentions(message);
			if (nmsg !== message)
				await info.warn(
					"To include mentions in the pinned message, you must have permission to MENTION_EVERYONE.",
				);
			message = nmsg;
		}
		message = message.trim();

		if (await cannotSendIn(channel, info)) return;

		// try sending once before committing to the pinbottom
		try {
			await sendPinBottom(info, channel.id);
		} catch (e) {
			await info.error(
				"I don't have permission to send messages in <#" +
					channel.id +
					"> :(",
			);
			return;
		}

		const chopts = await info.db.getChannelOptions();
		if (!chopts[channel.id]) chopts[channel.id] = {};
		chopts[channel.id].pinBottom = message;
		chopts[channel.id].pinBottomMentions = mentionsSetterCanSend(
			message,
			info.message.member!,
		);
		chopts[channel.id].lastestPinBottom = undefined;
		lastUpdatedTimesCache[channel.id] = undefined;
		await info.db.setChannelOptions(chopts);

		await info.success("Success!");
	},
);

//// TODO autoreact channel #memes [unicode emoji][unicode emoji]
//// that might be difficult
