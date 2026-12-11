import type {
	ContextMenuCommandRouter,
	SlashCommandRouter,
} from "../SlashCommandManager";

const fancylib = require("./fancylib") as typeof import("./fancylib");

export const fancylib_persistence = new Map<
	string,
	{ last_used: number; value: string }
>();

// let flib = require("fancylib")
// flib.initialize();

// and then we register stuff or something

export function registerFancylib(
	cmcr: ContextMenuCommandRouter,
	scr: SlashCommandRouter,
): void {
	fancylib.registerFancylib(cmcr, scr, { allow_overwrite: false });
}
