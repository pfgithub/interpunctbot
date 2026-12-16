// /emoji (and `ip!emoji :name:`): one of the server's custom emojis, who can use it
// (Discord's emoji roles) and its picture. Someone with Manage Expressions chooses the roles
// in a role menu, all at once, or lets everyone use it again; anyone else sees who can use
// it. The old `emoji restrict`, `emoji unrestrict` and `emoji inspect` say where they went.

import { PermissionFlagsBits as P } from "discord-api-types/v10";
import { customEmojiMarkup, customEmojiUrl } from "../../../lib/emoji-markup";
import { hasPermissions } from "../../../lib/permissions";
import type { RoleId } from "../../../lib/snowflake";
import {
	ACCENT,
	arg,
	code,
	button,
	command,
	container,
	element,
	inOnePlace,
	layout,
	joinText,
	mention,
	moved,
	roleSelect,
	row,
	runnerHasIn,
	section,
	textBlock,
	thumbnail,
	userMarkdown,
	userPlain,
	type Command,
	type Catalog,
	type GuildCtx,
	type GuildEmoji,
	type InServer,
} from "../../framework";
import { plainOf } from "../../framework";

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

const shown = (e: GuildEmoji) => userMarkdown(customEmojiMarkup(e));

/** Who can use it, in words. */
function whoCanUse(t: Catalog, roles: readonly string[]) {
	return roles.length
		? t.emoji.panel.onlyRoles(
				roles.map((r) => mention({ role: r, ping: false })),
			)
		: t.emoji.panel.everyone;
}

function render(e: State, ctx: GuildCtx) {
	const canChange = runnerHasIn(ctx, ctx.channelId, P.ManageGuildExpressions);
	const botCan =
		hasPermissions(
			ctx.guilds.botGuildPermissions(ctx.guild.id),
			P.ManageGuildExpressions,
		) !== false;
	const limited = e.roles.length > 0;
	const t = ctx.t.emoji.panel;
	return layout<Msg>([
		container<Msg>({ accent: limited ? ACCENT.on : ACCENT.off }, [
			section(
				joinText(
					[
						t.heading(shown(e), code(`:${e.name}:`)),
						whoCanUse(ctx.t, e.roles),
					],
					"\n",
				),
				thumbnail(customEmojiUrl(e, 96), {
					description: userPlain(e.name),
				}),
			),
			...(canChange && botCan
				? [
						row<Msg>(
							roleSelect({
								placeholder: t.rolesPlaceholder,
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
								label: t.letEveryone,
								style: "secondary",
								on: { t: "everyone" },
							}),
						]
					: []),
				button<Msg>({ label: t.picture, url: customEmojiUrl(e) }),
			),
		]),
		textBlock(
			canChange && !botCan
				? t.botNeedsPermission
				: canChange
					? t.howRolesWork
					: t.whoSets,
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
			ctx.guildT.framework.format.auditReason(
				plainOf(ctx.guildT.emoji.panel.changed),
				{
					id: ctx.user.id,
					name: ctx.user.displayName ?? ctx.user.name,
				},
			),
		);
		return { state: changed };
	},
});

const emojiCommand: Command = command({
	name: "emoji",
	docs: {
		path: "/help/emoji/emoji",
		description: (t) => t.emoji.command.description,
		extendedDescription: (t) => t.emoji.command.extendedDescription,
		examples: (t) => t.emoji.command.examples,
	},
	args: {
		emoji: arg.emoji({
			description: (t) => t.emoji.command.args.emoji,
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
	(t) => t.emoji.inOnePlace.what,
	emojiCommand,
	(t) => t.emoji.inOnePlace.after,
);

export const commands: Command[] = [
	emojiCommand,
	...["emoji restrict", "emoji unrestrict", "emoji inspect"].map((name) =>
		moved(name, IN_ONE_PLACE),
	),
];
