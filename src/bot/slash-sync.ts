// Keeps the commands registered with Discord in line with the bot's (slash-commands.ts),
// and reads their ids for slash command mentions.

import { isDeepStrictEqual } from "node:util";
import * as d from "discord-api-types/v10";
import { Routes } from "discord-api-types/v10";
import type { Bot } from "./app";
import { globalConfig, production } from "../config";
import { log } from "../observability/log";
import { isFirstProcess } from "../transport/edge-client";
import { setCommandIdRefresh, setCommandIds } from "./slash-mentions";
import type {
	SlashCommandList,
	UnsubmittedAPIApplicationCommand,
} from "./slash-commands";

type Deps = Pick<Bot, "core" | "guildState">;

/**
 * Whether this process syncs the (global) slash commands: in production the first bot
 * process; in development only when the config sets `slashCommandServer`, which turns the
 * sync on and names no server any more.
 */
function shouldUpdateCommandsHere() {
	if (production) return isFirstProcess();
	return !!syncInDevelopment;
}

const syncInDevelopment = globalConfig.slashCommandServer;
/** The application whose commands these are: READY's, so only after a shard is ready. */
function appId({ guildState }: Deps): string {
	const id = guildState.applicationId;
	if (id === undefined)
		throw new Error("no READY yet: application id unknown");
	return id;
}
async function getCommands(bot: Deps): Promise<d.APIApplicationCommand[]> {
	if (!shouldUpdateCommandsHere())
		throw new Error("Not supposed to update commands here");
	const res = await bot.core.rest.get(Routes.applicationCommands(appId(bot)));
	return res as d.APIApplicationCommand[];
}

async function addCommand(
	bot: Deps,
	commandData: UnsubmittedAPIApplicationCommand,
): Promise<d.APIApplicationCommand> {
	if (!shouldUpdateCommandsHere())
		throw new Error("Not supposed to update commands here");
	const res = await bot.core.rest.post(
		Routes.applicationCommands(appId(bot)),
		{
			body: commandData,
		},
	);
	return res as d.APIApplicationCommand;
}

async function removeCommand(bot: Deps, commandId: string): Promise<void> {
	if (!shouldUpdateCommandsHere())
		throw new Error("Not supposed to update commands here");
	await bot.core.rest.delete(
		Routes.applicationCommand(appId(bot), commandId),
	);
}

/**
 * Learn the registered commands' ids, for slash command mentions (src/bot/slash-mentions.ts).
 * Every process reads them; a failure leaves mentions in code style.
 */
async function loadCommandIds(bot: Deps): Promise<void> {
	try {
		const res = (await bot.core.rest.get(
			Routes.applicationCommands(appId(bot)),
		)) as d.APIApplicationCommand[];
		setCommandIds(res);
		log.info("slash commands: ids read", { count: res.length });
	} catch (e) {
		log.warn("slash commands: reading the command ids failed", { err: e });
	}
	setCommandIdRefresh(() => loadCommandIds(bot), Date.now());
}

function normalizeSCO(
	inv: d.APIApplicationCommandOption[],
): d.APIApplicationCommandOption[] {
	return JSON.parse(JSON.stringify(inv), (key, value: unknown) => {
		if (typeof value === "object" && value != null) {
			const fields = value as Record<string, unknown>;
			for (const [k, v] of Object.entries(fields)) {
				if (Array.isArray(v) && v.length === 0) delete fields[k];
				if (v === false) delete fields[k];
				if (v == null) delete fields[k];
				if (typeof v === "string") fields[k] = v.trim();
			}
		}
		return value;
	}) as d.APIApplicationCommandOption[];
}

function compareOptions(
	remote: d.APIApplicationCommandOption[],
	local: d.APIApplicationCommandOption[],
): "same" | "different" {
	if (isDeepStrictEqual(normalizeSCO(local), normalizeSCO(remote)))
		return "same";
	return "different";
}

function compareCommands(
	remote: d.APIApplicationCommand,
	local: UnsubmittedAPIApplicationCommand,
): "same" | "different" {
	if (
		remote.description !== local.description &&
		local.type === d.ApplicationCommandType.ChatInput
	)
		return "different";
	if (
		// eslint-disable-next-line @typescript-eslint/no-deprecated -- registered commands still carry it
		(remote.default_permission ?? true) !==
		// eslint-disable-next-line @typescript-eslint/no-deprecated -- registered commands still carry it
		(local.default_permission ?? true)
	)
		return "different";
	// who sees it and where (plans/ux-style.md DF1, DF2): a command that sets none keeps
	// Discord's defaults, whatever the registered one says
	if (
		(remote.default_member_permissions ?? null) !==
		(local.default_member_permissions ?? null)
	)
		return "different";
	for (const field of ["contexts", "integration_types"] as const)
		if (
			local[field] !== undefined &&
			!isDeepStrictEqual(remote[field] ?? null, local[field])
		)
			return "different";
	if (
		compareOptions(remote.options ?? [], local.options ?? []) ===
		"different"
	)
		return "different";
	return "same";
}

/**
 * Bring the commands registered with Discord in line with `commands` (the process that
 * syncs), and learn their ids (every process). After READY.
 */
export async function syncSlashCommands(
	bot: Deps,
	commands: SlashCommandList,
): Promise<void> {
	if (!shouldUpdateCommandsHere()) {
		log.info("Not updating slash commands in this process/config");
		await loadCommandIds(bot);
		return;
	}

	// Compare the registered global commands with ours and send only the ones that differ
	// (removed, changed or new), one call each.
	const currentSlashCommands = await getCommands(bot);

	for (const remote of currentSlashCommands) {
		// eslint-disable-next-line local/no-proto-key-lookup -- names come from Discord: the commands we registered
		const localUser = commands[remote.name];
		if (!localUser) {
			log.info("slash commands: removing", {
				command: remote.name,
				id: remote.id,
			});
			await removeCommand(bot, remote.id);
			continue;
		}
		const local = { ...localUser, name: remote.name };
		if (remote.type !== local.type) {
			log.info("slash commands: re-adding", {
				command: remote.name,
				id: remote.id,
			});
			await removeCommand(bot, remote.id);
			await addCommand(bot, local);
			continue;
		}
		if (compareCommands(remote, local) === "different") {
			log.info("slash commands: updating", {
				command: remote.name,
				id: remote.id,
			});
			await addCommand(bot, local);
			continue;
		}
	}
	for (const [cmdName, newCommand] of Object.entries(commands)) {
		const cmdFull: UnsubmittedAPIApplicationCommand = {
			...newCommand,
			name: cmdName,
		};
		if (!currentSlashCommands.find((csc) => csc.name === cmdName)) {
			log.info("slash commands: adding", { command: cmdName });
			await addCommand(bot, cmdFull);
		}
	}
	log.info("Slash commands up to date!");
	await loadCommandIds(bot);
}
