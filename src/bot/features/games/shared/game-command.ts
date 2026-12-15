// The games' text commands: `ip!<game>` starts that game as `/play game:<game>` does
// (play.ts). Slash has the one command, /play. Each game's command.ts has its docs.

import { command, type Command } from "../../../framework";
import { startGame, type GameId } from "../play";

type Docs = {
	path: string;
	usage: string;
	description: string;
	extendedDescription?: string;
	examples: ({ in: string; out: string } | { custom: string })[];
};

/** A game's text command: `ip!<name>` starts it as `/play game:<name>` does. */
export function gameCommand(opts: {
	/** its id in /play's games */
	name: GameId;
	docs: Docs;
	aliases?: string[];
	/** words after the name are ignored (else they are a usage error) */
	ignoreRest?: true;
	/** the server's fun setting doesn't turn it off */
	always?: true;
}): Command {
	return command({
		name: opts.name,
		docs: opts.docs,
		args: {},
		...(!opts.always && { requires: { fun: true } }),
		text: {
			aliases: opts.aliases,
			...(opts.ignoreRest && { ignoreRest: opts.ignoreRest }),
		},
		slash: false,
		run: (ctx) => startGame(ctx, opts.name),
	});
}
