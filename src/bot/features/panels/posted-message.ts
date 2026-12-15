// Apps → interpunct → Edit buttons: a message the builder posted (or grantrolebtn did),
// read back into the builder.

import {
	inServer,
	denial,
	designGist,
	dropBlocks,
	messageAction,
	postedDesign,
	rowsAsBlock,
	reply,
	type GuildCtx,
	type Design,
	type FetchedMessage,
	type Response,
} from "../../framework";
import type { FetchedButton } from "../../framework/context";
import { colorOfStyle, managesServer, type PanelButton } from "./panel";
import { grantedRole, inertButton } from "./buttons";
import { MAX_BUTTONS } from "./builder-state";
import { panelBuilder, stateOf, warn } from "./builder";

/** A posted button as the builder has it; undefined if it isn't a panel's. */
function fromPosted(ctx: GuildCtx, b: FetchedButton): PanelButton | undefined {
	const common = {
		color: colorOfStyle(b.style) ?? "secondary",
		label: b.label ?? "",
		// a custom emoji by its id, as the builder keeps them
		...(b.emoji
			? { emoji: /^<a?:\w*:(\d+)>$/.exec(b.emoji)?.[1] ?? b.emoji }
			: {}),
	};
	if (b.url) return { ...common, action: { kind: "link", url: b.url } };
	if (b.customId === inertButton.id())
		return { ...common, action: { kind: "nothing" } };
	const role = b.customId === undefined ? undefined : grantedRole(b.customId);
	if (!role) return undefined;
	return {
		...common,
		action: {
			kind: "role",
			role_id: role,
			role_name: ctx.guilds.role(ctx.guild.id, role)?.name ?? "",
		},
	};
}

/**
 * A posted message's text, or its design: what's above its rows of buttons (all of them
 * the builder's). A fancy message of one plain text is plain text again.
 */
function postedText(m: FetchedMessage): { text: string; design?: Design } {
	if (!m.layout) return { text: m.content.replaceAll("​", "").trim() };
	const posted = postedDesign(m);
	if (typeof posted === "string") return { text: "" };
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

/** Discord's link button style (FetchedButton.style is a plain number) */
const LINK_STYLE = 5;

function postedButtons(ctx: GuildCtx, m: FetchedMessage) {
	const all = (m.buttons ?? []).flat();
	const parsed = all
		.map((b) => fromPosted(ctx, b))
		.filter((b) => b !== undefined);
	// links alone (a design's own) don't make it a message with role buttons, and one
	// button that isn't ours makes it someone else's
	return all.some((b) => b.style !== LINK_STYLE) &&
		parsed.length === all.length
		? parsed
		: undefined;
}

export const editButtonsAction = messageAction({
	id: "buttons",
	label: "Edit buttons",
	async offer(ctx, m) {
		return (
			inServer(ctx) &&
			m.authorId === ctx.guilds.botUserId &&
			!!postedButtons(ctx, m) &&
			(await managesServer(ctx))
		);
	},
	async run(ctx, m): Promise<Response> {
		const no = await denial(
			ctx,
			{ guild: true, runner: ["manage_server"] },
			"change this message",
		);
		// the denial covers outside servers too (it requires one)
		if (no || !inServer(ctx))
			return reply(no ?? "This only works in a server.", {
				visibility: "private",
				tone: "warning",
			});
		const buttons = postedButtons(ctx, m);
		if (m.authorId !== ctx.guilds.botUserId || !buttons)
			return warn("That message isn't one of mine with buttons.");
		return panelBuilder.create(
			ctx,
			await stateOf(ctx, {
				...postedText(m),
				buttons: buttons.slice(0, MAX_BUTTONS),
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
