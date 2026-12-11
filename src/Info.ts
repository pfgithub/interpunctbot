import * as Discord from "discord.js";
import { guildState } from "../bot";
import { collectors } from "./collectors";
import Database from "./Database";
import { ilt, perr } from "./lib/errors";
import { safe, messages, templateGenerator } from "../messages";
import { globalConfig } from "./config";
import { docsURL, globalDocs } from "./NewRouter";
import { dgToDiscord } from "./parseDiscordDG";
import { legacyMessage, legacyReaction } from "./legacy";
import { InteractionHelper } from "./SlashCommandManager";

const result = {
	error: "<:failure:508841130503438356> Error: ",
	result: "",
	info: "<:info:508842207089000468> Info: ",
	success: "<:success:508840840416854026> Success: ", // Discord uses a gray ✔️ emoji for some reason. It could be backslashed but some other platforms do too
};

export function memberCanManageRole(
	member: Discord.GuildMember,
	role: Discord.Role,
): boolean {
	if (!member) return false;
	return (
		member.permissions.has("ManageRoles") &&
		(member.roles.highest.comparePositionTo(role) >= 0 ||
			member.permissions.has("Administrator"))
		// technically admins can't manage roles above them but too bad
	);
}

export async function permTheyCanManageRole(
	role: Discord.Role,
	info: Info,
): Promise<boolean> {
	if (!info.message.member!.permissions.has("ManageRoles")) {
		await info.docs("/errors/perm/manage-roles", "error");
		return false;
	}
	if (!memberCanManageRole(info.message.member!, role)) {
		await info.docs(
			"/errors/theirperms/manage-roles/not-high-enough",
			"error",
		);
		return false;
	}
	return true;
}

export async function permWeCanManageRole(
	role: Discord.Role,
	info: Info,
): Promise<boolean> {
	if (!info.myChannelPerms!.has("ManageRoles")) {
		await info.docs("/errors/ourperms/manage-roles", "error");
		return false;
	}
	if (!memberCanManageRole(await info.guild!.members.fetchMe(), role)) {
		await info.docs(
			"/errors/ourperms/manage-roles/not-high-enough",
			"error",
		);
		return false;
	}
	return true;
}

export const theirPerm = {
	manageBot: async (info: Info): Promise<boolean> => {
		if (!theirPerm.pm(false)(info)) {
			return false;
		}
		if (await info.theyHavePermsToManageBot()) {
			return true;
		}
		const mngbotrol = await info.db!.getManageBotRole();
		if (info.message.member!.roles.cache.has(mngbotrol.role)) {
			return true;
		}
		const frol = info.guild!.roles.resolve(mngbotrol.role);
		perr(
			info.error(
				"You need permisison to `Manage Server`" +
					(frol ? " or the role " + messages.role(frol) : "") +
					" to use this command",
			),
			"manage bot theirperm error",
		);
		return false;
	},
	manageChannels: (info: Info): boolean => {
		if (!theirPerm.pm(false)(info)) {
			return false;
		}
		if (info.authorPerms.manageChannel) {
			return true;
		}
		perr(
			info.error(
				"You need permisison to `Manage Channels` to use this command",
			),
			"manage channels theirperm error",
		);
		return false;
	},
	manageEmoji: (info: Info): boolean => {
		if (!theirPerm.pm(false)(info)) {
			return false;
		}
		if (info.authorPerms.manageEmoji) {
			return true;
		}
		perr(
			info.error(
				"You need permisison to `Manage Emojis` to use this command",
			),
			"manage emoji theirperm error",
		);
		return false;
	},
	manageMessages: (info: Info): boolean => {
		if (!theirPerm.pm(false)(info)) {
			return false;
		}
		if (info.authorPerms.manageMessages) {
			return true;
		}
		perr(
			info.error(
				"You need permisison to `Manage Messages` to use this command",
			),
			"manage messages theirperm error",
		);
		return false;
	},
	banMembers: (info: Info): boolean => {
		if (!theirPerm.pm(false)(info)) {
			return false;
		}
		if (info.authorPerms.banMembers) {
			return true;
		}
		perr(
			info.error(
				"You need permisison to `Ban Members` to use this command",
			),
			"manage messages theirperm error",
		);
		return false;
	},
	pm:
		(expected: boolean) =>
		(info: Info): boolean => {
			if (info.pm === expected) {
				return true;
			}
			perr(
				info.error("This command cannot be used in a PM"),
				"pm theirperm error",
			);
			return false;
		}, // I want an r.load() that calls startloading and awaits for it
	owner: (info: Info): boolean => {
		if (globalConfig.owners.includes(info.message.author.id)) {
			return true;
		}
		perr(
			info.error(
				"This command can only be used by the hoster of interpunct bot (@pfg#4865)",
			),
			"owner theirperm error",
		);
		return false;
	},
};

// todo remove these they are terrible and a waste of code
export const ourPerm = {
	manageChannels: (info: Info): boolean => {
		if (!theirPerm.pm(false)(info)) {
			return false;
		}
		if (info.myPerms.manageChannel) {
			return true;
		}
		perr(
			info.error(
				`${info.atme} needs permisison to \`Manage Channels\` to use this command.`,
			),
			"manage channels ourperm error",
		);
		return false;
	},
	manageEmoji: (info: Info): boolean => {
		if (!theirPerm.pm(false)(info)) {
			return false;
		}
		if (info.myPerms.manageEmoji) {
			return true;
		}
		perr(
			info.error(
				`${info.atme} needs permisison to \`Manage Emojis\` to use this command.`,
			),
			"manage emoji ourperm error",
		);
		return false;
	},
	manageMessages: (info: Info): boolean => {
		if (!theirPerm.pm(false)(info)) {
			return false;
		}
		if (info.myPerms.manageMessages) {
			return true;
		}
		perr(
			info.error(
				`${info.atme} needs permisison to \`Manage Messages\` to use this command.`,
			),
			"manage messages ourperm error",
		);
		return false;
	},
	banMembers: (info: Info): boolean => {
		if (!theirPerm.pm(false)(info)) {
			return false;
		}
		if (info.myPerms.banMembers) {
			return true;
		}
		perr(
			info.error(
				`${info.atme} needs permisison to \`Ban Members\` to use this command.`,
			),
			"manage messages ourperm error",
		);
		return false;
	},
};

export type MessageParametersType = Discord.BaseMessageOptions | string;

export type MessageLike = {
	channel: Discord.SendableChannels;
	guild: Discord.Message["guild"];
	member: Discord.Message["member"];
	author: Discord.Message["author"];
	client: Discord.Message["client"];
	content: Discord.Message["content"];
	delete: () => Promise<void>;
};

export default class Info {
	channel: Discord.SendableChannels;
	guild?: Discord.Guild | null;
	message: MessageLike;
	raw_message?: Discord.Message;
	raw_interaction?: InteractionHelper;
	other?: {
		startTime: number;
		infoPerSecond: number;
	};
	db?: Database;
	member?: Discord.GuildMember | null;
	/** the guild's prefix; "" in DMs */
	prefix: string;
	private readonly alert?: () => boolean;
	constructor(
		message: MessageLike,
		other?: {
			startTime: number;
			infoPerSecond: number;
			raw_message?: Discord.Message;
			raw_interaction?: InteractionHelper;
			/** the guild's prefix, if the caller has it (else it is loaded) */
			prefix?: string;
			/** whether a reply should ping and react (see shouldAlert) */
			shouldAlert?: () => boolean;
		},
	) {
		this.channel = message.channel;
		this.guild = message.guild;
		this.message = message;
		if (other?.raw_message) this.raw_message = other.raw_message;
		if (other?.raw_interaction)
			this.raw_interaction = other.raw_interaction;
		this.alert = other?.shouldAlert;

		this.member = message.member;
		this.other = other;
		this.db = this.guild ? new Database(this.guild.id) : undefined;
		if (other?.prefix !== undefined || !this.db) {
			this.prefix = other?.prefix ?? "";
		} else {
			// shown until the prefix has loaded (an interaction's replies rarely show it)
			this.prefix = "@inter·punct ";
			ilt(this.db.getPrefix(), "get db prefix")
				.then((res) => {
					if (!res.error) {
						this.prefix = res.result!; // typescript broke
					}
				})
				.catch((_) => _ as never);
		}
	}

	static msgopts = {
		allowedMentions: { parse: [], roles: [], users: [] },
		split: false,
	} as { allowedMentions: { parse: []; roles: []; users: [] }; split: false }; // Discord.MessageOptions
	static get result(): typeof result {
		return result;
	}
	static get theirPerm(): typeof theirPerm {
		return theirPerm;
	}
	static get ourPerm(): typeof ourPerm {
		return ourPerm;
	}
	get atme(): string {
		return this.message.client.user.toString();
	}
	get authorChannelPerms():
		Readonly<Discord.PermissionsBitField> | undefined | null {
		if ("guild" in this.channel) {
			return this.channel.permissionsFor(this.member!);
		}
		return undefined;
	}
	get authorGuildPerms():
		Readonly<Discord.PermissionsBitField> | undefined | null {
		if (this.member) {
			return this.member.permissions;
		}
		return undefined;
	}
	get myChannelPerms():
		Readonly<Discord.PermissionsBitField> | undefined | null {
		if ("guild" in this.channel) {
			// our own guild state (src/transport/guilds.ts): roles, overwrites, the bot's roles
			const bits = guildState.botPermissionsFor(this.channel.id);
			const mine =
				bits === undefined
					? undefined
					: new Discord.PermissionsBitField(bits).freeze();
			// a channel it doesn't know yet (shouldn't happen once the guild is known)
			return mine ?? this.channel.permissionsFor(this.guild!.members.me!);
		}
		return undefined;
	}
	async theyHavePermsToManageBot(): Promise<boolean> {
		if (this.authorGuildPerms?.has("ManageGuild") ?? true) {
			return true; // in pm or author has perm
		}
		const mngbotrol = await this.db!.getManageBotRole();
		if (this.message.member!.roles.cache.has(mngbotrol.role)) {
			return true;
		}
		return false; // does not have perm
	}
	get authorPerms(): {
		manageChannel: boolean;
		manageEmoji: boolean;
		manageMessages: boolean;
		banMembers: boolean;
	} {
		return {
			manageChannel: this.authorGuildPerms
				? this.authorGuildPerms.has("ManageChannels")
				: true,
			manageEmoji: this.authorGuildPerms
				? this.authorGuildPerms.has("ManageEmojisAndStickers")
				: true,
			manageMessages: this.authorChannelPerms
				? this.authorChannelPerms.has("ManageMessages")
				: true,
			banMembers: this.authorGuildPerms
				? this.authorGuildPerms.has("BanMembers")
				: true,
		};
	}
	get myPerms(): {
		manageBot: boolean;
		manageChannel: boolean;
		manageEmoji: boolean;
		manageMessages: boolean;
		banMembers: boolean;
	} {
		return {
			manageBot: this.myChannelPerms
				? this.myChannelPerms.has("ManageGuild")
				: true,
			manageChannel: this.myChannelPerms
				? this.myChannelPerms.has("ManageChannels")
				: true,
			manageEmoji: this.myChannelPerms
				? this.myChannelPerms.has("ManageEmojisAndStickers")
				: true,
			manageMessages: this.myChannelPerms
				? this.myChannelPerms.has("ManageMessages")
				: true,
			banMembers: this.myChannelPerms
				? this.myChannelPerms.has("BanMembers")
				: true,
		};
	}
	get pm(): boolean {
		return !this.guild;
	}
	async typing(): Promise<void> {
		await this.channel.sendTyping();
	}
	/**
	 * Whether a reply should ping the author and react to their message: when it wouldn't be
	 * noticed otherwise (the message is older than 3 s, or isn't the channel's latest).
	 */
	shouldAlert(): boolean {
		if (this.alert) return this.alert();
		if (this.raw_message) {
			if (Date.now() - this.raw_message.createdAt.getTime() > 3000)
				return true;
			if (this.raw_message.channel.lastMessageId !== this.raw_message.id)
				return true;
			return false;
		} else {
			return false;
		}
	}
	async _tryReply(
		values: Discord.BaseMessageOptions,
	): Promise<Discord.Message[] | undefined> {
		const atThem = this.message.author.toString();
		const shouldAlert = this.shouldAlert();
		const allowedMentions: Discord.MessageMentionOptions = shouldAlert
			? { users: [this.message.author.id], roles: [], parse: [] }
			: { users: [], roles: [], parse: [] };
		// TODO reply

		const msgtxt = atThem + ", " + values.content;
		const splitmsg = splitMessage(msgtxt);

		const resmsgs: Discord.Message[] = [];
		for (const [i, msgpart] of splitmsg.entries()) {
			const iltres = await ilt<Discord.Message>(
				this.message.channel.send({
					allowedMentions,
					...(i === 0 ? values : {}),
					content: msgpart,
				}),
				false,
			);
			if (iltres.error) {
				console.log(iltres.error);
				return;
			}
			resmsgs.push(iltres.result);
		}
		return resmsgs;
	}
	async accept(): Promise<void> {
		if (this.raw_interaction && !this.raw_interaction.has_ackd) {
			await this.raw_interaction.accept();
		}
	}
	async reply(
		resultType: string,
		value: MessageParametersType,
	): Promise<Discord.Message[] | undefined> {
		if (
			this.raw_interaction &&
			!this.raw_interaction.has_ackd &&
			typeof value === "string"
		) {
			try {
				await this.raw_interaction.reply(resultType + " " + value);
				return undefined;
			} catch (e) {
				console.log(e);
			}
		}

		let message: Discord.BaseMessageOptions =
			typeof value === "string" ? { content: value } : value;

		// Format the message with the correct result type
		message = {
			...message,
			content: resultType + " " + (message.content ?? ""),
		};

		// Reply to the message (or author)
		return await this._tryReply(message);
	}
	async error(msg: string): Promise<void> {
		if (this.raw_interaction) return await this.errorAlways(msg);

		const unknownCommandMessages = this.db
			? await this.db.getCommandErrors()
			: "always";
		if (
			unknownCommandMessages === "always" ||
			(unknownCommandMessages === "admins" &&
				(await this.theyHavePermsToManageBot()))
		) {
		} else {
			return;
		}
		return this.errorAlways(msg);
	}
	async errorAlways(msg: string): Promise<void> {
		if (this.raw_interaction && !this.raw_interaction.has_ackd) {
			try {
				await this.raw_interaction.replyHiddenHideCommand(
					"<:error:508841130503438356> " + msg,
				);
				return;
			} catch (e) {
				console.log(e);
			}
		}

		const reactOrNot = this.shouldAlert();

		if (reactOrNot && this.raw_message) {
			await ilt(this.raw_message.react("❌"), false);
		}
		if (
			!this.myChannelPerms ||
			this.myChannelPerms.has("UseExternalEmojis")
		) {
			await this.reply("<:error:508841130503438356>", msg);
		} else {
			await this.reply("❌", msg);
		}
		return;
	}
	async warn(msg: string): Promise<Discord.Message[] | undefined> {
		if (this.raw_interaction && !this.raw_interaction.has_ackd) {
			try {
				await this.raw_interaction.reply(
					"<:warning:508842207089000468> " + msg,
				);
				return;
			} catch (e) {
				console.log(e);
			}
		}

		const reactOrNot = this.shouldAlert();
		if (reactOrNot && this.raw_message) {
			await ilt(this.raw_message.react("⚠"), false);
		}
		let res;
		if (
			!this.myChannelPerms ||
			this.myChannelPerms.has("UseExternalEmojis")
		) {
			res = await this.reply("<:warning:508842207089000468>", msg);
		} else {
			res = await this.reply("⚠", msg);
		}
		// res && res.forEach(r => r.delete({ timeout: 20 * 1000 }));
		return res;
	}
	async success(msg: string): Promise<Discord.Message[] | undefined> {
		if (this.raw_interaction && !this.raw_interaction.has_ackd) {
			try {
				await this.raw_interaction.reply(
					"<:success:508840840416854026> " + msg,
				);
				return;
			} catch (e) {
				console.log(e);
			}
		}

		const reactOrNot = this.shouldAlert();
		if (reactOrNot && this.raw_message) {
			await ilt(this.raw_message.react("✅"), false);
		}
		let res;
		if (
			!this.myChannelPerms ||
			this.myChannelPerms.has("UseExternalEmojis")
		) {
			res = await this.reply("<:success:508840840416854026>", msg);
		} else {
			res = await this.reply("✅", msg);
		}
		// res && res.forEach(r => r.delete({ timeout: 20 * 1000 }));
		return res;
	}
	async docs(path: string, mode: "usage" | "error" | "full"): Promise<void> {
		const docsPage = globalDocs[path];
		if (!docsPage) {
			return await this.error(
				"Uh oh! This is an invalid message:( " + safe(path) + " ):",
			);
		}
		if (mode === "usage") {
			return await this.error(
				"Usage: " +
					dgToDiscord(docsPage.summaries.usage, this) +
					" (<" +
					docsURL(path) +
					">)",
			);
		}
		if (mode === "error") {
			return await this.error(
				dgToDiscord(docsPage.summaries.description, this) +
					"\n\n> More Info: <" +
					docsURL(path) +
					">",
			);
		}
		if (mode === "full") {
			await this.result(
				dgToDiscord(docsPage.body, this) +
					"\n\n> Full Page: <" +
					docsURL(path) +
					">",
			);
			return;
		}
		throw new Error("bad help :{ !! }:");
	}
	tag(
		str: TemplateStringsArray,
		...values: (string | { __raw: string })[]
	): string {
		const s = templateGenerator((q: string) =>
			q.replace(/[\\{|}]/g, "\\$1"),
		);
		return dgToDiscord(s(str, ...values), this);
		// return await info.error(info.tag`{Command|test} is {Reaction|${user input}}`)
	}
	async result(
		msg: MessageParametersType,
	): Promise<Discord.Message[] | undefined> {
		return await this.reply(result.result, msg);
	}
	async redirect(newcmd: string): Promise<never> {
		throw new Error("NOT IMPLEMENTED YET " + newcmd); // TODO for example .wr is just .speedrun leaderboard 1, so it could res.redirect("speedrun leaderboard 1 "+arguments)
	}
	// async confirm(who: string): boolean{
	//
	// }
	get handleReactions(): typeof handleReactions {
		return handleReactions;
	}
}

export function splitMessage(
	text: string,
	{ maxLength = 2000, char = "\n", prepend = "", append = "" } = {},
): string[] {
	if (text.length <= maxLength) return [text];
	const splitText = text.split(char);
	if (splitText.length === 1) throw new RangeError("SPLIT_MAX_LEN");
	const vdsajkn = [];
	let msg = "";
	for (const chunk of splitText) {
		if (msg && (msg + char + chunk + append).length > maxLength) {
			vdsajkn.push(msg + append);
			msg = prepend;
		}
		msg += (msg && msg !== prepend ? char : "") + chunk;
	}
	return vdsajkn.concat(msg).filter((m) => m);
}

/**
 * A collector's handle for the old code: `done` resolves when it ends and rejects with the
 * first error a callback throws, as discord.js's collectors did. `run` calls a callback
 * with what it collected unless the collector has ended meanwhile (building the
 * discord.js structure takes a tick).
 */
function legacyHandle(
	collect: (
		run: <T>(
			value: Promise<T | undefined>,
			cb: (value: T) => Promise<void>,
		) => void,
	) => ReturnType<typeof collectors.collect>,
): { end: () => void; done: Promise<void> } {
	let ended = false;
	let fail!: (e: unknown) => void;
	const failed = new Promise<never>((_, reject) => (fail = reject));
	const collector = collect((value, cb) => {
		value
			.then((v) => (v === undefined || ended ? undefined : cb(v)))
			.catch(fail);
	});
	void collector.done.then(() => (ended = true));
	return {
		end: () => {
			ended = true;
			collector.end();
		},
		done: Promise.race([collector.done, failed]),
	};
}

/**
 * Calls `cb` for each reaction a person (not a bot) adds to `msg`, until `end()`, or 15
 * minutes, or with `idle` once no reaction has come for that long
 * (src/bot/framework/events.ts).
 */
export function handleReactions(
	msg: Discord.Message,
	cb: (
		reaction: Discord.MessageReaction,
		user: Discord.User,
	) => Promise<void>,
	o: { idle?: number } = {},
): { end: () => void; done: Promise<void> } {
	return legacyHandle((run) =>
		collectors.collect({
			guildId: msg.guildId ?? undefined,
			channelId: msg.channelId,
			messageId: msg.id,
			idle: o.idle,
			onReaction: (raw) =>
				run(legacyReaction(raw, msg), async (r) => {
					if (!r.user.bot) await cb(r.reaction, r.user);
				}),
		}),
	);
}

/** Calls `cb` for each message sent in `channel` that passes `filter`, for `time` ms or until `end()`. */
export function handleMessages(
	channel: Discord.TextBasedChannel,
	o: { filter: (msg: Discord.Message) => boolean; time: number },
	cb: (msg: Discord.Message) => Promise<void>,
): { end: () => void; done: Promise<void> } {
	return legacyHandle((run) =>
		collectors.collect({
			guildId: "guildId" in channel ? channel.guildId : undefined,
			channelId: channel.id,
			time: o.time,
			onMessage: (raw) =>
				run(legacyMessage(raw), async (msg) => {
					if (o.filter(msg)) await cb(msg);
				}),
		}),
	);
}
