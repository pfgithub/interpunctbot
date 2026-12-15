// The games' text commands: `ip!<game>` starts that game as `/play game:<game>` does
// (play.ts). Slash has the one command, /play. Each game's command.ts holds its spec: its
// name, docs and aliases.

import {
	command,
	type Command,
	type CommandDocs,
	type Ctx,
	type Response,
} from "../../../framework";
import type { GameId } from "../play";

/** A game's text command, before it is given the way to start the game. */
export type GameCommand = {
	/** its id in /play's games */
	name: GameId;
	/** its help page, at a path of its own (a game's text command takes no arguments) */
	docs: Exclude<
		CommandDocs<Record<string, never>>,
		{ page: false } | { notice: true }
	> & { path: string };
	aliases?: string[];
	/** words after the name are ignored (else they are a usage error) */
	ignoreRest?: true;
	/** the server's fun setting doesn't turn it off */
	always?: true;
};

/** `ip!<name>`: starts the game with `start` (play.ts createPlay's startGame). */
export function textCommand(
	spec: GameCommand,
	start: (ctx: Ctx, id: GameId) => Promise<Response>,
): Command {
	return command({
		name: spec.name,
		docs: spec.docs,
		args: {},
		...(!spec.always && { requires: { fun: true } }),
		text: {
			aliases: spec.aliases,
			...(spec.ignoreRest && { ignoreRest: spec.ignoreRest }),
		},
		slash: false,
		run: (ctx) => start(ctx, spec.name),
	});
}
