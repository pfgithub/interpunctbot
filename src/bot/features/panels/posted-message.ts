// Apps → interpunct → Edit buttons: a message the builder posted (or grantrolebtn did),
// read back into the builder.

import { ButtonStyle } from "discord-api-types/v10";
import {
	denial,
	type Design,
	designGist,
	dropBlocks,
	type FetchedButton,
	type FetchedMessage,
	type GuildCtx,
	inServer,
	manageServer,
	messageAction,
	postedDesign,
	reply,
	type Response,
	rowsAsBlock,
	warning,
	inertButton,
	type Catalog,
	Plain,
} from "../../framework";
import { colorOfStyle, managesServer, type PanelButton } from "./stored-panel";
import { grantedRole } from "./buttons";
import { pickRoles } from "./role-picker";
import { MAX_BUTTONS } from "./builder-state";
import { panelBuilder, stateOf } from "./builder";
import { customEmojiId } from "../../../lib/emoji-markup";

/**
 * A posted button as the builder has it, and whether it is marked for a message whose
 * members pick one role; undefined if it isn't a panel's.
 */
function fromPosted(
	ctx: GuildCtx,
	b: FetchedButton,
): { button: PanelButton; one: boolean } | undefined {
	const common = {
		color: colorOfStyle(b.style) ?? "secondary",
		label: b.label ?? "",
		// a custom emoji by its id, as the builder keeps them
		...(b.emoji ? { emoji: customEmojiId(b.emoji) ?? b.emoji } : {}),
	};
	const notOne = (button: PanelButton) => ({ button, one: false });
	if (b.url)
		return notOne({ ...common, action: { kind: "link", url: b.url } });
	if (b.customId === undefined) return undefined;
	if (b.customId === inertButton.id())
		return notOne({ ...common, action: { kind: "nothing" } });
	const [prefix, ...parts] = b.customId.split("|");
	if (prefix === pickRoles.prefix) {
		const picks = pickRoles.parse(parts);
		return (
			picks && {
				button: { ...common, action: { kind: "choose" } },
				one: picks.one,
			}
		);
	}
	const granted = grantedRole(b.customId);
	if (!granted) return undefined;
	return {
		button: {
			...common,
			action: {
				kind: "role",
				role_id: granted.role,
				role_name:
					ctx.guilds.role(ctx.guild.id, granted.role)?.name ?? "",
			},
		},
		one: granted.one,
	};
}

/**
 * A posted message's text, or its design: what's above its rows of buttons (all of them
 * the builder's). A fancy message of one plain text is plain text again.
 */
function postedText(
	t: Catalog,
	m: FetchedMessage,
): { text: string; design?: Design } {
	if (!m.layout) return { text: m.content.replaceAll("​", "").trim() };
	const posted = postedDesign(t, m);
	if (posted instanceof Plain) return { text: "" };
	// every row is the builder's: one Role buttons block where the first was
	const d = rowsAsBlock(posted, "buttons");
	const rest = dropBlocks(d);
	const last = d.at(-1);
	// a text with the buttons under it is plain text again
	return rest.length === 1 &&
		rest[0]!.type === 10 &&
		d.length === 2 &&
		last?.type === 1
		? { text: rest[0]!.content }
		: { text: designGist(d).trim() || "🖼️", design: d };
}

/** The message's buttons, and whether its members pick one role; undefined if it isn't a panel. */
function postedButtons(
	ctx: GuildCtx,
	m: FetchedMessage,
): { buttons: PanelButton[]; one: boolean } | undefined {
	const all = (m.buttons ?? []).flat();
	const parsed = all
		.map((b) => fromPosted(ctx, b))
		.filter((b) => b !== undefined);
	// links alone (a design's own) don't make it a message with role buttons, and one
	// button that isn't ours makes it someone else's
	return all.some((b) => b.style !== ButtonStyle.Link) &&
		parsed.length === all.length
		? {
				buttons: parsed.map((p) => p.button),
				one: parsed.some((p) => p.one),
			}
		: undefined;
}

export const editButtonsAction = messageAction({
	id: "buttons",
	label: (t) => t.panels.posted.action,
	async offer(ctx, m) {
		return (
			inServer(ctx) &&
			m.authorId === ctx.guilds.botUserId &&
			!!postedButtons(ctx, m) &&
			(await managesServer(ctx))
		);
	},
	async run(ctx, m): Promise<Response> {
		const no = await denial(ctx, manageServer, ctx.t.panels.posted.change);
		if (no)
			return reply(no, {
				visibility: "private",
				tone: "warning",
			});
		// the denial covers outside servers (manageServer requires one)
		if (!inServer(ctx))
			throw new Error("manageServer allowed outside a server");
		const posted = postedButtons(ctx, m);
		if (m.authorId !== ctx.guilds.botUserId || !posted)
			return warning(ctx.t.panels.posted.notMine);
		return panelBuilder.create(
			ctx,
			await stateOf(ctx, {
				...postedText(ctx.t, m),
				buttons: posted.buttons.slice(0, MAX_BUTTONS),
				...(posted.one ? { one: true as const } : {}),
				channel: m.channelId,
				posted: {
					channel: m.channelId,
					message: m.id,
					...(m.layout ? { fancy: true as const } : {}),
				},
			}),
			{ visibility: "private" },
		);
	},
});
