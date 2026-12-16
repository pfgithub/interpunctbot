// /emoji (and `ip!emoji :name:`): one of the server's custom emojis, who can use it
// (Discord's emoji roles) and its picture. Someone with Manage Expressions chooses the roles
// in a role menu, all at once, or lets everyone use it again; anyone else sees who can use
// it. The old `emoji restrict`, `emoji unrestrict` and `emoji inspect` say where they went.

import { PermissionFlagsBits as P } from "discord-api-types/v10";
import { customEmojiMarkup, customEmojiUrl } from "../../../lib/emoji-markup";
import { hasPermissions } from "../../../lib/permissions";
import type { RoleId } from "../../../lib/snowflake";
import { auditReason, humanList } from "../../../lib/text";
import {
	ACCENT,
	arg,
	button,
	command,
	container,
	element,
	inOnePlace,
	layout,
	moved,
	raw,
	roleSelect,
	row,
	runnerHasIn,
	section,
	textBlock,
	thumbnail,
	type Command,
	type GuildCtx,
	type GuildEmoji,
	type InServer,
} from "../../framework";

/** The emoji as the page shows it; `roles` empty: everyone can use it. */
type State = GuildEmoji;
type Msg = { t: "roles"; values: string[] } | { t: "everyone" };

const MANAGE_EMOJI: InServer = {
	guild: true,
	runner: ["manage_emoji"],
	bot: ["manage_emoji"],
};

/** Discord's role menu takes 25 at most. */
const MAX_ROLES = 25;

const shown = (e: GuildEmoji) => customEmojiMarkup(e);

/** Who can use it, in words. */
function whoCanUse(roles: readonly string[]): string {
	return roles.length
		? `Only members with ${humanList(
				roles.map((r) => `<@&${r}>`),
				"or",
			)} can use it.`
		: "Everyone can use it.";
}

function render(e: State, ctx: GuildCtx) {
	const canChange = runnerHasIn(ctx, ctx.channelId, P.ManageGuildExpressions);
	const botCan =
		hasPermissions(
			ctx.guilds.botGuildPermissions(ctx.guild.id),
			P.ManageGuildExpressions,
		) !== false;
	const limited = e.roles.length > 0;
	return layout<Msg>([
		container<Msg>({ accent: limited ? ACCENT.on : ACCENT.off }, [
			section(
				// an emoji's name is letters, digits and underscores: nothing to escape
				raw(
					[`## ${shown(e)} \`:${e.name}:\``, whoCanUse(e.roles)].join(
						"\n",
					),
				),
				thumbnail(customEmojiUrl(e, 96), { description: e.name }),
			),
			...(canChange && botCan
				? [
						row<Msg>(
							roleSelect({
								placeholder: "Roles that can use it",
								min: 0,
								max: MAX_ROLES,
								defaults: e.roles,
								on: { t: "roles", values: [] },
							}),
						),
					]
				: []),
			row<Msg>(
				...(canChange && botCan && limited
					? [
							button<Msg>({
								label: "Let everyone use it",
								style: "secondary",
								on: { t: "everyone" },
							}),
						]
					: []),
				button<Msg>({ label: "Picture", url: customEmojiUrl(e) }),
			),
		]),
		textBlock(
			raw(
				canChange && !botCan
					? "-# ⚠️ I need **Manage Expressions** to change who can use it. A server admin can give it to my role in Server Settings → Roles."
					: canChange
						? "-# Members with any of the roles can use it, in messages and reactions. Nobody chosen: everyone can."
						: "-# Who can use it is set by members with **Manage Expressions**.",
			),
		),
	]);
}

export const emojiPanel = element<State, Msg, InServer>({
	kind: "EMOJI",
	openedBy: { slash: "emoji", text: "emoji" },
	requires: MANAGE_EMOJI,
	encode: (msg) => [msg.t === "roles" ? "r" : "e"],
	decode([tag, ...values]) {
		if (tag === "r") return { t: "roles", values };
		if (tag === "e") return { t: "everyone" };
		return undefined;
	},
	render,
	async update(e, msg, ctx) {
		const guildId = ctx.guild.id;
		// the menu lists the server's roles: @everyone is the server's id, and isn't one
		const roles = (msg.t === "roles" ? msg.values : []).filter(
			(r) => r !== guildId,
		) as RoleId[];
		const changed = await ctx.discord.setEmojiRoles(
			guildId,
			e.id,
			roles,
			auditReason("Changed", {
				id: ctx.user.id,
				name: ctx.user.displayName ?? ctx.user.name,
			}),
		);
		return { state: changed };
	},
});

export const emojiCommand: Command = command({
	name: "emoji",
	docs: {
		path: "/help/emoji/emoji",
		description:
			"See who can use one of this server's emojis, and choose the roles that can.",
		extendedDescription:
			"Anyone can see who can use an emoji. With Manage Expressions, a role menu chooses the roles that can use it, all at once; with none chosen, everyone can. {Interpunct} needs Manage Expressions too.\n\n{Heading|Common problems}\n- \"I need a custom emoji from this server here\" → Pick one of this server's own emojis. Emojis from other servers and Discord's built-in emojis can't be limited.\n- No role menu → You need Manage Expressions to change who can use an emoji.",
		examples: ["emoji :pog:"],
	},
	args: {
		emoji: arg.emoji({
			description: "One of this server's custom emojis",
			suggest: true,
		}),
	},
	requires: { guild: true },
	async run(ctx, { emoji }) {
		const e = await ctx.discord.emoji(ctx.guild.id, emoji.id);
		return emojiPanel.create(ctx, e, { visibility: "private" });
	},
});

const IN_ONE_PLACE = inOnePlace(
	"Who can use an emoji is",
	emojiCommand,
	" with the emoji shows its roles, and a role menu there changes them.",
);

export const commands: Command[] = [
	emojiCommand,
	...["emoji restrict", "emoji unrestrict", "emoji inspect"].map((name) =>
		moved(name, IN_ONE_PLACE),
	),
];
