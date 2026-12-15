// Routes for game buttons in the custom_id formats from before the games were elements.
//
// - `GAME|<id, base 36>|<kind>|<stage>|<name>`: a game stored in `elements` under the same
//   id. The name is the game's element message (shared/game.ts buttonNameCodec), so the
//   press goes to the game as if it were an element button.
// - `fancylib|<version>|<hash>`: rock paper scissors whose state was kept in memory only;
//   a restart ended every one.

import { ROUTE_PREFIXES } from "./shared/kinds";
import {
	elementRoute,
	fail,
	markup,
	route,
	slashMention,
} from "../../framework";

export const oldGameIds = elementRoute({
	prefix: ROUTE_PREFIXES.oldGame,
	parse([id, kind, stage, name]) {
		if (kind === undefined) return undefined;
		const n = parseInt(id!, 36); // the id comes before the kind, which is set
		return {
			kind,
			// an id no row has: the press answers "This game no longer exists."
			id: Number.isSafeInteger(n) && n >= 1 ? n : 0,
			// a stage or name that can't be read: the press redraws the game
			stage:
				stage !== undefined && /^\d+$/.test(stage) ? +stage : undefined,
			parts: name?.split(",") ?? [],
		};
	},
});

export const expiredRockPaperScissors = route({
	prefix: ROUTE_PREFIXES.expiredRockPaperScissors,
	parse: () => ({}),
	handle: () =>
		fail(
			markup`This game ended when I restarted. To start a new one, use ${slashMention("play")}.`,
		),
});
