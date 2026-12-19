// "Choose roles" on a message with role buttons (`PICKROLES|<sender>`, with `|1` when its
// members pick one of its roles): a private menu of the message's roles with the
// presser's own chosen. Choosing gives the ones added and takes off the ones left out,
// while the member who posted the message may still give each, as its buttons check.

import { discordErrorCode } from "../../../lib/discord-errors";
import {
	isSnowflake,
	everyoneRole,
	type RoleId,
	type UserId,
} from "../../../lib/snowflake";
import {
	container,
	element,
	emojiText,
	fail,
	joinText,
	layout,
	mention,
	reply,
	route,
	row,
	select,
	textBlock,
	treeText,
	userPlain,
	type GuildCtx,
	type InServer,
	type Text,
	type TextNode,
} from "../../framework";
import { ONE_ROLE, panelRoles, senderRefusal } from "./buttons";

type Choice = { role: RoleId; label: string; emoji?: string };

type State = {
	/** who posted the message: the roles are given while they may give them */
	sender: UserId;
	one?: true;
	roles: Choice[];
	/** the roles of the menu the presser has, as last chosen */
	has: RoleId[];
	/** what the last choice changed */
	note?: TextNode;
};

type Msg = { values: string[] };

const roleMention = (role: string): Text => mention({ role, ping: false });

export const rolePicker = element<State, Msg, InServer>({
	kind: "ROLE_PICK",
	requires: { guild: true },
	encode: () => ["p"],
	// the select's choices come after its parts
	decode: ([tag, ...values]) => (tag === "p" ? { values } : undefined),
	render(s, ctx) {
		const said = ctx.t.panels.buttons.picker;
		return layout<Msg>([
			container<Msg>({}, [
				textBlock(said.heading(!!s.one)),
				row<Msg>(
					select<Msg>({
						placeholder: said.none,
						min: 0,
						max: s.one ? 1 : s.roles.length,
						options: s.roles.map((c) => ({
							label: userPlain(c.label),
							value: c.role,
							...(c.emoji ? { emoji: c.emoji } : {}),
							default: s.has.includes(c.role),
						})),
						on: { values: [] },
					}),
				),
				...(s.note ? [textBlock(treeText(s.note))] : []),
			]),
		]);
	},
	async update(s, msg, ctx) {
		const said = ctx.t.panels.buttons;
		const offered = new Set(s.roles.map((c) => c.role));
		const picked = msg.values
			.filter((v): v is RoleId => offered.has(v as RoleId))
			.slice(0, s.one ? 1 : undefined);
		// what the member has now, which may have changed since the menu was drawn
		const has = s.roles
			.map((c) => c.role)
			.filter((r) => ctx.user.roles.includes(r));
		const give = picked.filter((r) => !has.includes(r));
		const takeOff = has.filter((r) => !picked.includes(r));
		for (const r of [...give, ...takeOff]) {
			const refused = await refusal(ctx, r, s.sender);
			if (refused)
				return { response: reply(refused, { visibility: "private" }) };
		}
		const guildId = ctx.guild.id;
		try {
			for (const r of give)
				await ctx.discord.addRole(guildId, ctx.user.id, r);
			for (const r of takeOff)
				await ctx.discord.removeRole(guildId, ctx.user.id, r);
		} catch (e) {
			// Discord refused (the bot can't give it any more): say so; anything else is ours
			if (discordErrorCode(e) === undefined) throw e;
			return {
				response: fail(
					said.errorGiving(
						emojiText("error"),
						ctx.t.framework.format.listText(
							[...give, ...takeOff].map(roleMention),
							"and",
						),
					),
				),
			};
		}
		const list = (roles: RoleId[]) =>
			ctx.t.framework.format.listText(roles.map(roleMention), "and");
		const lines = [
			...(give.length ? [said.picker.gave(list(give))] : []),
			...(takeOff.length ? [said.picker.tookOff(list(takeOff))] : []),
		];
		const note = lines.length ? joinText(lines, "\n") : said.picker.nothing;
		return { state: { ...s, has: picked, note: note.node } };
	},
});

/** Why the role can't be given or taken off with the message's buttons; undefined if it can. */
async function refusal(
	ctx: GuildCtx,
	role: RoleId,
	sender: UserId,
): Promise<Text | undefined> {
	const guildId = ctx.guild.id;
	if (role === everyoneRole(guildId) || !ctx.guilds.role(guildId, role))
		return ctx.t.panels.buttons.missing(roleMention(role));
	return await senderRefusal(ctx, role, sender);
}

/** `PICKROLES|<sender>[|1]`: opens the menu of the pressed message's roles. */
export const pickRoles = route({
	prefix: "PICKROLES",
	requires: { guild: true },
	parse([sender, ...rest]) {
		if (!isSnowflake(sender)) return undefined;
		const one = rest.length === 1 && rest[0] === ONE_ROLE;
		if (rest.length && !one) return undefined;
		return { sender: sender as UserId, one };
	},
	async handle(ctx, { sender, one }) {
		const guildId = ctx.guild.id;
		const roles = panelRoles(ctx.message?.buttons ?? []).flatMap(
			(r): Choice[] => {
				const known = ctx.guilds.role(guildId, r.role);
				if (!known || r.role === everyoneRole(guildId)) return [];
				return [
					{
						role: r.role,
						label: known.name.slice(0, 100) || r.label || r.role,
						...(r.emoji ? { emoji: r.emoji } : {}),
					},
				];
			},
		);
		if (!roles.length) return fail(ctx.t.panels.buttons.picker.noRoles);
		return rolePicker.create(
			ctx,
			{
				sender,
				...(one ? { one: true as const } : {}),
				roles,
				has: roles
					.map((c) => c.role)
					.filter((r) => ctx.user.roles.includes(r)),
			},
			{ visibility: "private" },
		);
	},
});
