// emoji restrict / unrestrict / inspect: which roles may use one of the server's custom
// emojis (Discord's emoji roles).

import { auditReason } from "../../../lib/text";
import {
	arg,
	callOf,
	command,
	raw,
	reply,
	roleDisplay,
	type Ctx,
	type GuildCtx,
	type GuildEmoji,
	type Command,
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

/** Who can use `e` now that its roles are `roles`, and how to undo a limit. */
async function whoCanUse(
	ctx: GuildCtx,
	e: GuildEmoji,
	roles: readonly string[],
): Promise<string> {
	if (roles.length === 0) return "Anyone can now use this emoji.";
	const undo = await callOf(ctx, unrestrict, { emoji: e.id });
	return (
		"This emoji can now only be used by members with any of these roles:\n" +
		roleList(roles) +
		`\n> If this was a mistake, reset the restrictions for this emoji with ${undo.markdown}`
	);
}

/** The audit log entry's reason: who ran the command, by the name the server shows. */
const reason = (ctx: Ctx) =>
	auditReason("Changed", { id: ctx.user.id, name: ctx.user.displayName });

const restrict = command({
	name: "emoji restrict",
	slash: false,
	docs: {
		path: "/help/emoji/restrict",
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
				`Role ${roleDisplay(ctx.guilds, guildId, role.id)} added to restrictions for ${shown(e)}. ` +
					(await whoCanUse(ctx, e, roles)),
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
				`Role <@&${role.id}> removed from restrictions for ${shown(e)}. ` +
					(await whoCanUse(ctx, e, roles)),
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

export const commands: Command[] = [restrict, unrestrict, inspect];
