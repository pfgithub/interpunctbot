// The games' refusal when the bot lacks a permission in the channel: the framework's own
// words for a missing bot permission (requires.ts), checked here because a game starts
// from the game picker, not from a command with `requires`.

import {
	denial,
	fail,
	type BotPerm,
	type Ctx,
	type Plain,
	type Response,
} from "../../../framework";

/**
 * The refusal when the bot lacks `perm` in this channel, saying it's needed to `action`
 * ("play trivia"); undefined if it has it, or outside a server (nothing to check there).
 */
export async function botNeeds(
	ctx: Ctx,
	perm: BotPerm,
	action: Plain,
): Promise<Response | undefined> {
	if (!ctx.guild) return undefined;
	const refused = await denial(ctx, { bot: [perm] }, action);
	return refused ? fail(refused) : undefined;
}
