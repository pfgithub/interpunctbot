// emoji restrict / unrestrict / inspect: which roles may use one of the server's custom
// emojis (Discord's emoji roles).

import {
	arg,
	command,
	raw,
	reply,
	roleDisplay,
	type Ctx,
	type GuildCtx,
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
async function undoHint(ctx: GuildCtx, e: GuildEmoji): Promise<string> {
	const prefix = await ctx.guild.settings.getPrefix(); // requires.guild
	return `> If this was a mistake, reset the restrictions for this emoji with \`${prefix}emoji unrestrict ${e.id}\``;
}

/** The audit log entry's reason: who ran the command, by the name the server shows. */
const reason = (ctx: Ctx) => `@${ctx.user.displayName ?? ctx.user.id}`;

const restrict = command({
	name: "emoji restrict",
	slash: false,
	docs: {
		path: "/help/emoji/restrict",
		usage: "emoji restrict {Required|emoji} {Required|role}",
		description:
			"Let only members with a role use one of this server's emojis. Adds one role each time; run it again to add more. Members with any of the emoji's roles can use it. Undo with {Command|emoji unrestrict}.",
		extendedDescription: `{Heading|Common problems}
- Only the first role was added: the command adds one role each time.
- "You need the Manage Expressions permission" → Get Manage Expressions, and give it to {Interpunct} too.`,
		examples: [
			{
				in: "emoji restrict :pog: {Atmention|vip}",
				out: "{Emoji|success} Role @vip added to restrictions for :pog:. This emoji can now only be used by members with any of these roles:\n- {Atmention|vip}\n\n> If this was a mistake, reset the restrictions for this emoji with {Code|ip!emoji unrestrict 123456789012345678}",
			},
		],
	},
	args: {
		emoji: emojiArg(),
		role: arg.role({
			description:
				"The role that can use the emoji (mention, name or ID)",
			fuzzy: true,
		}),
	},
	requires: MANAGE_EMOJI,
	async run(ctx, { emoji, role }) {
		const guildId = ctx.guild.id; // requires.guild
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
		usage: "emoji unrestrict {Required|emoji} {Optional|role}",
		description:
			"Remove a role from an emoji's limit, or let everyone use the emoji again. With a role, removes only that role. Without one, removes every limit and anyone can use the emoji.",
		extendedDescription:
			"Give the role's exact name, a mention or its ID: similar names don't work here.",
		examples: [
			{
				in: "emoji unrestrict :pog:",
				out: "{Emoji|success} Removed all restrictions for :pog:. Anyone can now use this emoji.",
			},
		],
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
		const guildId = ctx.guild.id; // requires.guild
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
		usage: "emoji inspect {Required|emoji}",
		description:
			"Show which roles can use an emoji, and its image link. Anyone can use it.",
		examples: [
			{
				in: "emoji inspect :pog:",
				out: "{Bold|Emoji :pog:}:\nThis emoji can only be used by members with at least one of these roles:\n- {Atmention|vip}\n{Bold|Image}: https://cdn.discordapp.com/emojis/….png",
			},
		],
	},
	args: { emoji: emojiArg() },
	requires: { guild: true },
	async run(ctx, { emoji }) {
		const e = await ctx.discord.emoji(ctx.guild.id, emoji.id);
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
			summary:
				"Limit one of your server's emojis to members with certain roles.",
			short: `{Title|Emoji}
{Interpunct} can limit a custom emoji from your server so only members with certain roles can use it. Members without one of those roles can't use the emoji.

{Heading|Set it up}
1. Give {Interpunct} the Manage Expressions permission (Server Settings → Roles).
2. Add a role to the emoji with {Command|emoji restrict}. Run it again to add another role: members with any of the roles can use the emoji.
3. Check which roles can use it with {Command|emoji inspect}.
4. To remove one role, or every limit, use {Command|emoji unrestrict}.

{CmdSummary|emoji restrict}
{CmdSummary|emoji unrestrict}
{CmdSummary|emoji inspect}

{Heading|Common problems}
- "I need a custom emoji from this server here" → Pick a custom emoji from this server. Emojis from other servers and Discord's built-in emojis can't be limited.
- Only the first role was added: {Command|emoji restrict} adds one role each time. Run it once per role.
- "More than one role matches that" → Mention the role instead of typing its name.`,
		},
	],
};
