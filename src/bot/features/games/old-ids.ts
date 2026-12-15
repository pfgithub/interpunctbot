// Buttons the games posted before they moved to the framework.
//
// - `GAME|<id, base 36>|<kind>|<stage>|<name>`: a game whose row was copied into
//   `elements` with the same id (migrations/20261211160100_games_to_elements.js). The name
//   is the game's element message (lib.ts), so the press goes to the game as if it were an
//   element button. The panel editor's PANL is the panels feature's element.
// - `fancylib|<version>|<hash>`: rock paper scissors under libfancy, which kept its
//   state in memory; every such button had expired after a restart already.

import { ROUTE_PREFIXES } from "./shared/kinds";
import { elementRoute, fail, md, route, slashMention } from "../../framework";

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
	// libfancy kept these games in memory: a restart ended every one
	handle: () =>
		fail(
			md`This game ended when I restarted. To start a new one, use ${slashMention("play")}.`,
		),
});
