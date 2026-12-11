// emoji restrict / unrestrict / inspect: which roles may use one of the server's custom
// emojis (Discord's emoji roles).

import {
	arg,
	command,
	raw,
	reply,
	roleDisplay,
	type Ctx,
	type Feature,
	type GuildEmoji,
} from "../../framework";

const MANAGE_EMOJI = {
	guild: true,
	runner: ["manage_emoji"],
	bot: ["manage_emoji"],
} as const;

const emojiArg = () =>
	arg.emoji({ description: "A custom emoji from this server" });

const shown = (e: GuildEmoji) => `<${e.animated ? "a" : ""}:${e.name}:${e.id}>`;
const roleList = (roles: readonly string[]) =>
	roles.map((r) => `- <@&${r}>\n`).join("");

/** The answer's last line: how to undo, with the server's prefix. */
async function undoHint(ctx: Ctx, e: GuildEmoji): Promise<string> {
	const prefix = await ctx.guild!.settings.getPrefix(); // requires.guild
	return `> If this was a mistake, reset the restrictions for this emoji with \`${prefix}emoji unrestrict ${e.id}\``;
}

/** The audit log entry's reason: who ran the command. */
const reason = (ctx: Ctx) => `@${ctx.user.id}`;

const restrict = command({
	name: "emoji restrict",
	slash: false,
	docs: {
		path: "/help/emoji/restrict",
		usage: "emoji restrict {Required|{Emoji|emoji}} {Required|{Role|role list}}",
		description:
			"restrict an emoji so only people with one of the specified roles can use it",
		examples: [],
	},
	args: {
		emoji: emojiArg(),
		role: arg.role({ description: "The role that can use the emoji" }),
	},
	requires: MANAGE_EMOJI,
	async run(ctx, { emoji, role }) {
		const guildId = ctx.guild!.id; // requires.guild
		const before = await ctx.discord.emoji(guildId, emoji.id);
		const roles = [...new Set([...before.roles, role.id])];
		const e = await ctx.discord.setEmojiRoles(
			guildId,
			emoji.id,
			roles,
			reason(ctx),
		);
		return reply(
			raw(
				`Role ${roleDisplay(ctx.guilds, guildId, role.id)} added to restrictions for ${shown(e)}. This emoji can now only be used by members with any of these roles:\n` +
					roleList(roles) +
					"\n" +
					(await undoHint(ctx, e)),
			),
			{ tone: "success" },
		);
	},
});

const unrestrict = command({
	name: "emoji unrestrict",
	slash: false,
	docs: {
		path: "/help/emoji/unrestrict",
		usage: "emoji unrestrict {Optional|{Emoji|emoji}} {Optional|{Role|role}}",
		description: "unrestrict an emoji so anyone can use it",
		examples: [],
	},
	args: {
		emoji: emojiArg(),
		role: arg.optional(
			arg.role({
				description:
					"The role to remove (leave empty to let everyone use the emoji)",
			}),
		),
	},
	requires: MANAGE_EMOJI,
	async run(ctx, { emoji, role }) {
		const guildId = ctx.guild!.id; // requires.guild
		if (!role) {
			const e = await ctx.discord.setEmojiRoles(
				guildId,
				emoji.id,
				[],
				reason(ctx),
			);
			return reply(
				raw(
					`Removed all restrictions for ${shown(e)}. Anyone can now use this emoji.`,
				),
				{ tone: "success" },
			);
		}
		const before = await ctx.discord.emoji(guildId, emoji.id);
		const roles = before.roles.filter((r) => r !== role.id);
		const e = await ctx.discord.setEmojiRoles(
			guildId,
			emoji.id,
			roles,
			reason(ctx),
		);
		return reply(
			raw(
				`Role <@&${role.id}> removed from restrictions for ${shown(e)}. This emoji can now only be used by members with any of these roles:\n` +
					roleList(roles) +
					"\n" +
					(await undoHint(ctx, e)),
			),
			{ tone: "success" },
		);
	},
});

const inspect = command({
	name: "emoji inspect",
	slash: false,
	docs: {
		path: "/help/emoji/inspect",
		usage: "emoji inspect {Required|{Emoji|emoji}}",
		description: "get information about an emoji",
		examples: [],
	},
	args: { emoji: emojiArg() },
	requires: { guild: true },
	async run(ctx, { emoji }) {
		const e = await ctx.discord.emoji(ctx.guild!.id, emoji.id);
		const url = `https://cdn.discordapp.com/emojis/${e.id}.${e.animated ? "gif" : "png"}`;
		return reply(
			raw(
				`**Emoji ${shown(e)}**:\n` +
					(e.roles.length
						? "This emoji can only be used by members with at least one of these roles:\n" +
							roleList(e.roles)
						: "") +
					`**Image**: ${url}`,
			),
		);
	},
});

export const emoji: Feature = {
	name: "emoji",
	commands: [restrict, unrestrict, inspect],
	docsPages: [
		{
			path: "/help/emoji",
			title: "Emoji",
			summary: "commands for managing emoji",
			body: `{Title|Emoji}

{Interpunct} has the ability to restrict emojis so only people with certain roles can use them.

{CmdSummary|emoji restrict}
{CmdSummary|emoji unrestrict}
{CmdSummary|emoji inspect}`,
		},
	],
};
