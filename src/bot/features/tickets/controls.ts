// The buttons on a ticket's first message: Close, and Claim when self-assign is on. Anyone
// who can see the ticket may press them, as with the 🗑️ and 📝 reactions on tickets
// opened before the buttons (hooks.ts), and with the same checks.
//
// Close asks first, privately (plans/ux-style.md D2-D5): Close ticket, Close and don't ask
// again (D6: the presser isn't asked on this server for 30 days; /preferences changes it),
// or Cancel. The 🗑️ reaction closes at once, as it always did: a reaction can't ask privately.

import { durationFormat } from "../../../lib/duration-format";
import {
	askedBy,
	button,
	checkAnswer,
	commandRef,
	confirmation,
	fail,
	finished,
	md,
	message,
	none,
	raw,
	readAsked,
	reply,
	route,
	type Button,
	type Ctx,
	type GuildCtx,
	type Response,
	type Row,
	textWithMentions,
} from "../../framework";
import { skip, skips } from "../preferences/storage";
import {
	CREATOR_CANT_CLOSE,
	DEFAULT_DELETE_TIME,
	closeTicket,
	mayClose,
} from "./close";
import { ticketMessage } from "./messages";
import { ticketConfig, type TicketConfig } from "./storage";

/** The ticket in this channel: in the ticket category, named ticket-… or closing-…. */
function isTicket(ctx: Ctx, config: TicketConfig): boolean {
	const channel = ctx.guilds.channel(ctx.channelId);
	const name = channel?.name ?? "";
	return (
		config.main.category !== undefined &&
		channel?.categoryId === config.main.category &&
		(name.startsWith("ticket-") || name.startsWith("closing-"))
	);
}

const NOT_A_TICKET = "This isn't a ticket any more.";

/** The first press, or an answer to the question: close, close and don't ask again, or not. */
type CloseArgs =
	| { press: true }
	| { press: false; go: "close" | "skip" | "no"; user: string; at: number };

/** Closes the ticket as the presser; the answer when it didn't close. */
async function closeNow(ctx: GuildCtx): Promise<Response | undefined> {
	const closed = await closeTicket(ctx, ctx.channelId, ctx.user);
	if (closed === "refused") return fail(CREATOR_CANT_CLOSE);
	if (closed === "closing") return fail("This ticket is already closing.");
	if (closed === "gone") return fail(NOT_A_TICKET);
	return undefined; // the notice in the channel says who closed it
}

export const closeButton = route<CloseArgs, { guild: true }>({
	prefix: "TICKET_CLOSE",
	requires: { guild: true },
	parse([go, user, at]) {
		if (go === undefined) return { press: true };
		const asked = readAsked(user, at);
		if ((go !== "close" && go !== "skip" && go !== "no") || !asked)
			return undefined;
		return { press: false, go, ...asked };
	},
	async handle(ctx, args): Promise<Response> {
		const guild = ctx.guild;
		const config = await ticketConfig(guild.id);
		if (!isTicket(ctx, config)) return fail(NOT_A_TICKET);
		const channel = ctx.guilds.channel(ctx.channelId);
		if (!args.press) {
			const early = checkAnswer(ctx, args, {
				use: raw("press Close on the ticket's first message"),
				does: "close this ticket",
				nothing: "the ticket stays open",
			});
			if (early) return early;
			if (args.go === "no")
				return finished("Canceled. The ticket stays open.");
			const until =
				args.go === "skip"
					? await skip(
							guild.id,
							ctx.user.id,
							"ticket_close",
							ctx.now(),
						)
					: undefined;
			const failed = await closeNow(ctx);
			if (failed) return failed;
			return finished(
				until === undefined
					? "Closed."
					: md`Closed. I won't ask again before you close a ticket on this server, until ${raw(`<t:${Math.floor(until / 1000)}:D>`)}. To change that, use ${await commandRef(ctx, "preferences", "preferences")}.`,
			);
		}
		if ((channel?.name ?? "").startsWith("closing-"))
			return fail("This ticket is already closing.");
		if (!mayClose(ctx, config, channel?.topic ?? "", ctx.user))
			return fail(CREATOR_CANT_CLOSE);
		if (await skips(guild.id, ctx.user.id, "ticket_close", ctx.now()))
			return (await closeNow(ctx)) ?? none;
		const asked = askedBy(ctx);
		const deleteTime = config.main.deletetime || DEFAULT_DELETE_TIME;
		return reply(
			confirmation({
				question: "Close this ticket?",
				detail: `The channel is deleted ${durationFormat(deleteTime)} after it closes. Until then, Reopen on the notice brings it back.`,
				undoable: true,
				action: "Close ticket",
				confirm: { customId: closeButton.id("close", ...asked) },
				dontAsk: {
					label: "Close, don't ask again",
					customId: closeButton.id("skip", ...asked),
				},
				cancel: { customId: closeButton.id("no", ...asked) },
			}),
			{ visibility: "private" },
		);
	},
});

/** Posts "This ticket has been assigned to …" (`messages.selfassign`). */
export async function claimTicket(
	ctx: Pick<Ctx, "discord">,
	channelId: string,
	config: TicketConfig,
	user: { id: string; name?: string },
): Promise<void> {
	const { content, allowed } = ticketMessage(config, "selfassign", user);
	await ctx.discord.send(
		channelId,
		message(textWithMentions(content, allowed)),
	);
}

export const claimButton = route({
	prefix: "TICKET_CLAIM",
	requires: { guild: true },
	parse: () => ({}),
	async handle(ctx) {
		const config = await ticketConfig(ctx.guild.id);
		if (!isTicket(ctx, config)) return fail(NOT_A_TICKET);
		if (!config.main.enable_assignment)
			return fail("Claiming tickets is off on this server.");
		const name = ctx.guilds.channel(ctx.channelId)?.name ?? "";
		if (name.startsWith("closing-")) return fail("This ticket is closing.");
		if (name === "ticket-" + ctx.user.id)
			return fail("You can't claim your own ticket.");
		await claimTicket(ctx, ctx.channelId, config, ctx.user);
		return none;
	},
});

/** The row under a new ticket's first message; `extra`: other features' buttons (quickrank's). */
export function controlsRow(
	config: TicketConfig,
	extra: readonly Button<never>[] = [],
): Row<never> {
	return [
		button({
			label: "Close",
			emoji: "🗑️",
			style: "danger",
			customId: closeButton.id(),
		}),
		...(config.main.enable_assignment
			? [
					button({
						label: "Claim",
						emoji: "📝",
						style: "secondary",
						customId: claimButton.id(),
					}),
				]
			: []),
		...extra,
	];
}
