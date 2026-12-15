// Keeps the commands registered with Discord in line with the bot's (slash-commands.ts),
// and reads their ids for slash command mentions.

import { isDeepStrictEqual } from "node:util";
import * as d from "discord-api-types/v10";
import type { Bot } from "./app";
import { globalConfig } from "../config";
import { env } from "../env";
import { logger } from "../observability/log";
import { isFirstProcess } from "../transport/bot-process";
import { setCommandIdRefresh, setCommandIds } from "./slash-mentions";
import type {
	SlashCommandList,
	UnsubmittedAPIApplicationCommand,
} from "./slash-commands";
import { testEvent } from "../observability/test-events";

const log = logger("slash commands");

type Deps = Pick<Bot, "rest" | "guildState">;

/**
 * Whether this process syncs the (global) slash commands: in production the first bot
 * process; in development only when the config sets `syncSlashCommands`.
 */
function shouldUpdateCommandsHere() {
	if (env.production) return isFirstProcess();
	return globalConfig.syncSlashCommands;
}

/** The application whose commands these are: READY's, so only after a shard is ready. */
function appId({ guildState }: Deps): string {
	const id = guildState.applicationId;
	if (id === undefined)
		throw new Error("no READY yet: application id unknown");
	return id;
}
async function loadCommands(bot: Deps): Promise<d.APIApplicationCommand[]> {
	if (!shouldUpdateCommandsHere())
		throw new Error("Not supposed to update commands here");
	return await bot.rest.call("GET /applications/:app/commands", {
		params: { app: appId(bot) },
	});
}

async function addCommand(
	bot: Deps,
	commandData: UnsubmittedAPIApplicationCommand,
): Promise<d.APIApplicationCommand> {
	if (!shouldUpdateCommandsHere())
		throw new Error("Not supposed to update commands here");
	return await bot.rest.call("POST /applications/:app/commands", {
		params: { app: appId(bot) },
		// a chat input or context menu command, never an entry point
		body: commandData as d.RESTPostAPIApplicationCommandsJSONBody,
	});
}

async function removeCommand(bot: Deps, commandId: string): Promise<void> {
	if (!shouldUpdateCommandsHere())
		throw new Error("Not supposed to update commands here");
	await bot.rest.call("DELETE /applications/:app/commands/:command", {
		params: { app: appId(bot), command: commandId },
	});
}

/**
 * Learn the registered commands' ids, for slash command mentions (src/bot/slash-mentions.ts).
 * Every process reads them; a failure leaves mentions in code style.
 */
async function loadCommandIds(bot: Deps): Promise<void> {
	try {
		const res = await bot.rest.call("GET /applications/:app/commands", {
			params: { app: appId(bot) },
		});
		setCommandIds(res);
		log.info("ids read", { count: res.length });
		testEvent({ event: "slashIdsRead", count: res.length });
	} catch (e) {
		log.warn("reading the ids failed", { err: e });
	}
	setCommandIdRefresh(() => loadCommandIds(bot), Date.now());
}

function normalizeOptions(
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
	if (isDeepStrictEqual(normalizeOptions(local), normalizeOptions(remote)))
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
		log.info("not syncing in this process");
		testEvent({ event: "slashCommandsSynced", synced: false });
		await loadCommandIds(bot);
		return;
	}

	// Compare the registered global commands with ours and send only the ones that differ
	// (removed, changed or new), one call each.
	const currentSlashCommands = await loadCommands(bot);

	for (const remote of currentSlashCommands) {
		// eslint-disable-next-line local/no-proto-key-lookup -- names come from Discord: the commands we registered
		const localUser = commands[remote.name];
		if (!localUser) {
			log.info("removing", {
				command: remote.name,
				id: remote.id,
			});
			await removeCommand(bot, remote.id);
			continue;
		}
		const local = { ...localUser, name: remote.name };
		if (remote.type !== local.type) {
			log.info("re-adding", {
				command: remote.name,
				id: remote.id,
			});
			await removeCommand(bot, remote.id);
			await addCommand(bot, local);
			continue;
		}
		if (compareCommands(remote, local) === "different") {
			log.info("updating", {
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
			log.info("adding", { command: cmdName });
			await addCommand(bot, cmdFull);
		}
	}
	log.info("up to date");
	testEvent({ event: "slashCommandsSynced", synced: true });
	await loadCommandIds(bot);
}
