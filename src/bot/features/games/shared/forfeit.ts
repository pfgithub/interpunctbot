// The Give Up confirmation: a message only the presser sees, which asks before a game is
// given up, and offers the win to a player whose opponent stopped moving (lobby.ts
// IDLE_MS). Its buttons act on the game's row and edit the game's message: the game
// decides through its own update, as GIVE_UP.confirmed or GIVE_UP.claim (game.ts).

import type { ChannelId, MessageId } from "../../../../lib/snowflake";
import {
	ACCENT,
	container,
	element,
	fail,
	joinText,
	layout,
	mention,
	textBlock,
	timestamp,
	row,
	type Ctx,
	type Response,
	type Text,
} from "../../../framework";
import { logger } from "../../../../observability/log";
import {
	GAME_OPENED_BY,
	GAME_USAGE_KEY,
	GIVE_UP,
	buttonNameCodec,
	refuse,
	type Game,
	type GameUpdate,
} from "./game";
import { gameButton } from "./buttons";
import { OTHER_KINDS } from "./kinds";
import { storedGameState, twoPlayerGame } from "./registry";

const log = logger("games");

/** A win to claim: from the player whose move it was, idle since `since` (ms). */
type Claim = { from: string; since: number };

export type ForfeitState = {
	/** the game's row and element kind */
	game: number;
	kind: string;
	/** the game's message */
	channel: string;
	message: string;
	/** Give Up is offered (else only claiming the win) */
	giveUp?: true;
	claim?: Claim;
	/** what the presser did */
	done?: "gave_up" | "claimed";
};

/** The confirmation, which only the presser sees: in their language. */
function render(s: ForfeitState, ctx: Ctx) {
	const ft = ctx.t.games.forfeit;
	if (s.done)
		return layout<string>([
			container({}, [
				textBlock(s.done === "gave_up" ? ft.gaveUp : ft.claimed),
			]),
		]);
	const lines: Text[] = [];
	if (s.giveUp) lines.push(ft.question);
	if (s.claim)
		lines.push(
			ft.claimable(
				mention({ user: s.claim.from, ping: false }),
				timestamp(Math.floor(s.claim.since / 1000), "R"),
			),
		);
	return layout<string>([
		container({ ...(s.giveUp && { accent: ACCENT.danger }) }, [
			textBlock(joinText(lines, "\n")),
			row<string>(
				...(s.giveUp ? [gameButton("give_up", ft.giveUp, "deny")] : []),
				...(s.claim ? [gameButton("claim", ft.claim, "accept")] : []),
			),
		]),
	]);
}

export const forfeit: Game<ForfeitState> = element<ForfeitState, string>({
	kind: OTHER_KINDS.forfeit,
	usageKey: GAME_USAGE_KEY,
	openedBy: GAME_OPENED_BY,
	...buttonNameCodec,
	render,
	async update(s, name, ctx): Promise<GameUpdate<ForfeitState>> {
		const ft = ctx.t.games.forfeit;
		const entry = twoPlayerGame(s.kind);
		if (!entry) throw new Error(`forfeit: no two-player game ${s.kind}`);
		// done: the message has no buttons
		const pressed = name === "give_up" ? GIVE_UP.confirmed : GIVE_UP.claim;
		return await ctx.elements.withLock(s.game, async () => {
			const stored = await ctx.elements.load(s.game);
			const state: unknown =
				stored && stored.kind === s.kind
					? storedGameState(entry.game, stored.state)
					: undefined;
			if (!stored || state === undefined) return refuse(ft.noGame);
			const game: Game<unknown> = entry.game;
			// the game's own update decides, as a press on its message
			const result = await game.update(state, pressed, {
				...ctx,
				element: { id: s.game, stage: stored.stage },
				// a press made from the private confirmation: the game message's buttons are unknown
				message: { id: s.message as MessageId, buttons: [] },
			});
			if ("modal" in result) throw new Error("forfeit: a modal");
			if (result.state === undefined)
				return { response: result.response ?? fail(ft.noGame) };
			const at = {
				id: s.game,
				stage: stored.stage + 1,
				state: result.state,
			};
			const view = game.viewAt(ctx, at);
			if (
				!(await ctx.elements.advance(
					s.game,
					stored.stage,
					result.state,
					ctx.now(),
				))
			)
				return refuse(ft.changed);
			await ctx.discord
				.edit(s.channel as ChannelId, s.message as MessageId, view)
				// the game's message may have been deleted; the game is over all the same
				.catch((err: unknown) =>
					log.warn("editing the game failed", { err }),
				);
			return {
				state: {
					...s,
					done: name === "give_up" ? "gave_up" : "claimed",
				},
			};
		});
	},
});

/**
 * The confirmation for a press on a game's message (its row and message: ctx.element and
 * ctx.message), only the presser sees: Give Up, the win to claim, or both.
 */
export async function offerForfeit(
	ctx: Ctx,
	/** the game's element kind */
	kind: string,
	offer: { giveUp?: true; claim?: Claim },
): Promise<Response> {
	if (!ctx.element || !ctx.message)
		throw new Error("offerForfeit: not a press on a game");
	return await forfeit.create(
		ctx,
		{
			game: ctx.element.id,
			kind,
			channel: ctx.channelId,
			message: ctx.message.id,
			...offer,
		},
		{ visibility: "private" },
	);
}
