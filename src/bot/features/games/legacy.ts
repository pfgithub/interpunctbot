// Buttons the games posted before they moved to the framework.
//
// - `GAME|<id, base 36>|<kind>|<stage>|<name>`: a game whose row was copied into
//   `elements` with the same id (migrations/20261211150000_games_to_elements.js). The name
//   is the game's element message (lib.ts), so the press goes to the game as if it were an
//   element button. A kind that isn't a game here (the panel editor's PANL) is left to
//   the old code.
// - `fancylib|<version>|<hash>`: rock paper scissors under libfancy, which kept its
//   state in memory; every such button had expired after a restart already.

import { elementRoute, raw, reply, route } from "../../framework";

export const legacyGame = elementRoute({
	prefix: "GAME",
	parse([id, kind, stage, name]) {
		if (name === undefined || !/^\d+$/.test(stage)) return undefined;
		const n = parseInt(id, 36);
		return {
			kind,
			// an id no row has: "This game no longer exists.", as before
			id: Number.isSafeInteger(n) && n >= 1 ? n : 0,
			stage: +stage,
			parts: name.split(","),
		};
	},
});

export const expiredFancylib = route({
	prefix: "fancylib",
	parse: () => ({}),
	// libfancy's error, as it answered
	handle: () =>
		reply(raw("× Error: Component has expired."), {
			visibility: "private",
		}),
});
