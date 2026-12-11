// Interactions and the slash command registrations. Every command, component and modal is
// the command framework's (src/bot/framework); this file answers the interactions it has
// no handler for, gives it the InteractionHelper that responds to one, and keeps the
// commands registered with Discord in sync with the framework's.

import { core, guildState } from "../bot";
import { ilt, logCommand, production } from "./lib/errors";
import { globalConfig } from "./config";
import { isDeepStrictEqual } from "node:util";
import * as d from "discord-api-types/v10";
import { Routes } from "discord-api-types/v10";
import { dgToPlain } from "./docs/dg";
import {
	setRegisteredSlashCommands,
	slashFormOfTextCommand,
} from "./docs/slashforms";
import type { RawFile } from "@discordjs/rest";
import { countInvocation, countResult, type InvocationKind } from "./usage";
import { log } from "./log";
import { isFirstProcess } from "./transport/edge-client";
import { framework } from "./bot/framework/runtime";
import { interactionChannelId } from "./bot/framework/interactions";

type NamelessAPIApplicationCommand = Omit<
	UnsubmittedAPIApplicationCommand,
	"name"
>;
type UnsubmittedAPIApplicationCommand = Omit<
	d.APIApplicationCommand,
	"id" | "application_id" | "version"
>;

function enterSafeMode(
	emsg: string,
	value: d.APIInteractionResponse | d.APIModalInteractionResponse,
): d.APIInteractionResponse {
	// if it says something like ""
	// components[1].components[0] we know exactly which one to fix
	// but that might allow for like double errors and stuff
	// so for now I'll just get rid of all of them
	return JSON.parse(
		JSON.stringify(value, (k, v) => {
			return v;
		}),
	);
}

// Interaction responses are raw REST calls, which have no allowed_mentions default:
// default to no pings. A response that should ping sets its own.
function withNoPingsDefault<T>(body: T): T {
	if (body == null || typeof body !== "object") return body;
	if ("allowed_mentions" in body) return body;
	return { ...body, allowed_mentions: { parse: [] } };
}
function responseWithNoPingsDefault<
	T extends { type: d.InteractionResponseType; data?: unknown },
>(value: T): T {
	if (
		value.type !== d.InteractionResponseType.ChannelMessageWithSource &&
		value.type !== d.InteractionResponseType.UpdateMessage
	)
		return value;
	if (value.data == null) return value;
	return { ...value, data: withNoPingsDefault(value.data) };
}

type InteractionResponse =
	d.APIInteractionResponse | d.APIModalInteractionResponse;

/** The initial response to an interaction: Discord accepts exactly one, within 3 s. */
type InitialResponse = {
	type: d.InteractionResponseType;
	ephemeral: boolean;
	/** Sent by the "answer within 3 s" safeguard, not by a handler. */
	auto: boolean;
	/** Resolves to whether Discord took it. */
	done: Promise<boolean>;
	/** A deferred reply (type 5) whose "thinking…" message was since replaced (edited or deleted). */
	original_filled: boolean;
};

/** Defer an unanswered interaction this long after we got it (Discord's limit is 3 s from its creation). */
const AUTO_DEFER_AFTER_RECEIVED_MS = 2000;
const AUTO_DEFER_AFTER_CREATED_MS = 2500;

function snowflakeTime(id: string): number {
	return Number(BigInt(id) >> 22n) + 1420070400000;
}
function isEphemeralResponse(value: InteractionResponse): boolean {
	const data =
		"data" in value
			? (value.data as { flags?: number } | undefined)
			: undefined;
	return ((data?.flags ?? 0) & d.MessageFlags.Ephemeral) !== 0;
}
function errorCode(e: unknown): unknown {
	return e != null && typeof e === "object" && "code" in e
		? e.code
		: undefined;
}

/**
 * Responds to one interaction. Discord takes exactly one initial response
 * (a second one fails with "Interaction has already been acknowledged") and only
 * within 3 s ("Unknown interaction" after). This class is the only place that
 * sends it: the first sendRaw() is the initial response, and everything after it
 * becomes what Discord allows then: a followup message, or an edit of the
 * deferred/original message. So no handler, error path or timer can ack twice.
 */
class InteractionHelper {
	raw_interaction: d.APIInteraction | d.APIModalSubmitInteraction;
	private initial: InitialResponse | null = null;
	/** A handler has responded (the safeguard's defer doesn't count). */
	private answered = false;
	private auto_defer_timer: NodeJS.Timeout | undefined;

	constructor(
		raw_interaction: d.APIInteraction | d.APIModalSubmitInteraction,
	) {
		this.raw_interaction = raw_interaction;
	}

	async sendRaw(
		value: InteractionResponse,
		files?: RawFile[],
	): Promise<void> {
		this.answered = true;
		if (!this.initial) {
			await this.sendInitial(value, files, false);
			return;
		}
		await this.sendAfterInitial(value, files);
	}

	private async sendInitial(
		value: InteractionResponse,
		files: RawFile[] | undefined,
		auto: boolean,
	): Promise<void> {
		value = responseWithNoPingsDefault(value);
		const route = Routes.interactionCallback(
			this.raw_interaction.id,
			this.raw_interaction.token,
		);
		let retry_error: Error | undefined;
		const initial: InitialResponse = {
			type: value.type,
			ephemeral: isEphemeralResponse(value),
			auto,
			done: (async () => {
				try {
					await core.rest.post(route, { body: value, files });
					return true;
				} catch (e) {
					if (errorCode(e) === 40060) return true; // someone (a REST retry) already did
					await ilt(
						Promise.reject(e as Error),
						"interaction sendraw",
					);
					if (String(e).includes("Invalid Form Body")) {
						// Not acknowledged: try once more, and let the handler see the error.
						try {
							await core.rest.post(route, {
								body: enterSafeMode(String(e), value),
								files,
							});
							return true;
						} catch (e2) {
							retry_error =
								e2 instanceof Error
									? e2
									: new Error(String(e2));
						}
					}
					return false;
				}
			})(),
			original_filled: false,
		};
		this.initial = initial;
		const ok = await initial.done;
		if (!ok && retry_error !== undefined) {
			// Discord rejected the body, so the interaction is still unanswered.
			this.initial = null;
			this.answered = false;
			throw retry_error;
		}
	}

	/** Anything after the initial response: followups and edits. */
	private async sendAfterInitial(
		value: InteractionResponse,
		files: RawFile[] | undefined,
	): Promise<void> {
		const initial = this.initial!;
		if (!(await initial.done))
			throw new Error(
				"This interaction's initial response failed; can't respond to it any more.",
			);
		const app = this.raw_interaction.application_id;
		const token = this.raw_interaction.token;
		switch (value.type) {
			case d.InteractionResponseType.DeferredChannelMessageWithSource:
			case d.InteractionResponseType.DeferredMessageUpdate:
				return; // already answered
			case d.InteractionResponseType.UpdateMessage: {
				if (
					initial.type ===
					d.InteractionResponseType.DeferredChannelMessageWithSource
				)
					initial.original_filled = true;
				await core.rest.patch(
					Routes.webhookMessage(app, token, "@original"),
					{ body: withNoPingsDefault(value.data ?? {}), files },
				);
				return;
			}
			case d.InteractionResponseType.ChannelMessageWithSource: {
				const data = withNoPingsDefault(value.data ?? {});
				if (
					initial.type ===
						d.InteractionResponseType
							.DeferredChannelMessageWithSource &&
					!initial.original_filled
				) {
					initial.original_filled = true;
					if (isEphemeralResponse(value) === initial.ephemeral) {
						// the "thinking…" message becomes the reply; its edit takes only
						// IS_COMPONENTS_V2 of the flags (a layout reply sets it here)
						const rest: { flags?: number } = { ...data };
						if ((rest.flags ?? 0) & d.MessageFlags.IsComponentsV2)
							rest.flags = d.MessageFlags.IsComponentsV2;
						else delete rest.flags;
						await core.rest.patch(
							Routes.webhookMessage(app, token, "@original"),
							{ body: rest, files },
						);
						return;
					}
					// visibility can't change after deferring: replace it
					await core.rest.delete(
						Routes.webhookMessage(app, token, "@original"),
					);
				}
				await core.rest.post(Routes.webhook(app, token), {
					body: data,
					files,
				});
				return;
			}
			case d.InteractionResponseType.Modal:
				if (initial.auto) {
					// Too slow to open the modal in time; it has to be the first response.
					await core.rest.post(Routes.webhook(app, token), {
						body: {
							content: "× That took too long. Please try again.",
							flags: d.MessageFlags.Ephemeral,
							allowed_mentions: { parse: [] },
						},
					});
					return;
				}
				throw new Error(
					"A modal must be the first response to an interaction.",
				);
			default:
				throw new Error(
					"Can't send response type " +
						value.type +
						" after the initial response.",
				);
		}
	}

	/**
	 * The safeguard: if nothing has answered by ~2 s, defer, so a slow handler
	 * (database, outside HTTP, big permission checks) still gets its reply in.
	 * Timed by the wall clock because Discord's limit is.
	 */
	startAutoDefer(): void {
		const received = Date.now();
		const deadline = Math.min(
			received + AUTO_DEFER_AFTER_RECEIVED_MS,
			snowflakeTime(this.raw_interaction.id) +
				AUTO_DEFER_AFTER_CREATED_MS,
		);
		const tick = () => {
			this.auto_defer_timer = undefined;
			if (this.initial) return;
			const left = deadline - Date.now();
			// short steps: under 1 s, so test harness timer scaling leaves them alone
			if (left > 0) {
				this.auto_defer_timer = setTimeout(tick, Math.min(left, 500));
				return;
			}
			const i = this.raw_interaction;
			const updates_message =
				i.type === d.InteractionType.MessageComponent ||
				(i.type === d.InteractionType.ModalSubmit && i.message != null);
			this.sendInitial(
				{
					type: updates_message
						? d.InteractionResponseType.DeferredMessageUpdate
						: d.InteractionResponseType
								.DeferredChannelMessageWithSource,
				},
				undefined,
				true,
			).catch((e: unknown) =>
				log.error("interaction auto-defer failed", { err: e }),
			);
		};
		tick();
	}

	/** The handler is done: stop the safeguard, and remove a "thinking…" message nobody filled in. */
	async finish(): Promise<void> {
		if (this.auto_defer_timer) clearTimeout(this.auto_defer_timer);
		this.auto_defer_timer = undefined;
		const initial = this.initial;
		if (!initial || !initial.auto || this.answered) return;
		if (
			initial.type !==
				d.InteractionResponseType.DeferredChannelMessageWithSource ||
			initial.original_filled
		)
			return;
		if (!(await initial.done)) return;
		initial.original_filled = true;
		await this.delete();
	}

	async delete(): Promise<void> {
		const initial = this.initial;
		if (!initial)
			throw new Error("delete before responding to the interaction");
		if (!(await initial.done)) return;
		if (
			initial.type ===
			d.InteractionResponseType.DeferredChannelMessageWithSource
		)
			initial.original_filled = true;
		await core.rest.delete(
			Routes.webhookMessage(
				this.raw_interaction.application_id,
				this.raw_interaction.token,
				"@original",
			),
		);
	}
	/** An ephemeral reply that pings no one. */
	async replyHiddenHideCommand(message: string): Promise<void> {
		await this.sendRaw({
			type: d.InteractionResponseType.ChannelMessageWithSource,
			data: {
				content: message,
				flags: 1 << 6,
				allowed_mentions: { parse: [] },
			},
		});
	}
}

/**
 * An interaction no framework handler takes, for the usage counters (src/usage.ts):
 * counted under "unknown" names, never option values or custom_id data.
 */
function unknownUsage(
	i: d.APIInteraction,
): { kind: InvocationKind; name: string } | undefined {
	switch (i.type) {
		case d.InteractionType.MessageComponent:
			return { kind: "component", name: "unknown" };
		case d.InteractionType.ModalSubmit:
			return { kind: "component", name: "modal" };
		case d.InteractionType.ApplicationCommand:
			return i.data.type === d.ApplicationCommandType.ChatInput
				? { kind: "slash", name: "/unknown" }
				: { kind: "context_menu", name: "unknown" };
		default:
			return undefined; // autocomplete
	}
}

function on_interaction(interaction: d.APIInteraction) {
	// commands and components on the framework (src/bot/framework) handle themselves
	const handled = framework.handleInteraction(
		interaction,
		() => new InteractionHelper(interaction),
	);
	if (handled) {
		handled.catch((e: unknown) =>
			log.error("framework interaction failed", { err: e }),
		);
		return;
	}
	logCommand(
		interaction.guild_id,
		interactionChannelId(interaction),
		interaction.member?.user.id ?? interaction.user?.id,
		interaction.type === d.InteractionType.ApplicationCommand
			? "/" + interaction.data.name
			: "@" + interaction.type,
	);
	// autocomplete gets no answer: Discord shows no suggestions
	if (interaction.type === d.InteractionType.ApplicationCommandAutocomplete)
		return;
	const usage = unknownUsage(interaction);
	if (usage) countInvocation(usage.kind, usage.name, interaction.guild_id);
	const helper = new InteractionHelper(interaction);
	helper.startAutoDefer();
	ilt(answerUnknown(interaction, helper), false)
		.then(async (res) => {
			if (usage)
				countResult(
					usage.kind,
					usage.name,
					res.error ? "error" : "ok",
					interaction.guild_id,
				);
			if (res.error) {
				log.error("handle interaction failed", { err: res.error });
				// the same helper: a followup if it had already responded
				await helper.replyHiddenHideCommand(
					"Uh oh! Something went wrong while handling this interaction",
				);
			}
			await helper.finish();
		})
		.catch((e: unknown) =>
			log.error("handle interaction: error reply failed", { err: e }),
		);
}

const ERROR = "<:error:508841130503438356> ";

/** The answer to an interaction nothing handles: a button, modal or command that's gone. */
async function answerUnknown(
	i: d.APIInteraction,
	helper: InteractionHelper,
): Promise<void> {
	const hidden = (text: string) => helper.replyHiddenHideCommand(text);
	const channelId = interactionChannelId(i);
	if (i.guild_id === undefined || channelId === undefined)
		return await hidden("× DMs not supported.");
	if (i.type === d.InteractionType.MessageComponent) {
		// split always returns at least one part
		const kind = i.data.custom_id.split("|")[0]!.replace(/^#.+?#/, "");
		return await hidden(ERROR + "Unsupported button kind `" + kind + "`.");
	}
	if (i.type === d.InteractionType.ModalSubmit)
		return await hidden("× Modal expired.");
	if (i.type !== d.InteractionType.ApplicationCommand)
		return await hidden("× Interaction not supported.");
	// unknown: let it through, as the framework does
	const perms = guildState.botPermissionsFor(channelId);
	if (
		perms !== undefined &&
		(perms & d.PermissionFlagsBits.ViewChannel) === 0n
	)
		return await hidden(
			"Commands cannot be used in this channel because I don't have permission to see it.",
		);
	switch (i.data.type) {
		case d.ApplicationCommandType.ChatInput:
			return await hidden(
				ERROR +
					"Unsupported interaction / This command should not exist.",
			);
		case d.ApplicationCommandType.User:
		case d.ApplicationCommandType.Message:
			return await hidden(
				"× Unsupported interaction / This command should not exist",
			);
		default:
			return await hidden("× This type of command is not yet supported.");
	}
}

/** A docs description as plain text for Discord's slash UI, which shows no Markdown. */
export function slashPlainText(dg: string): string {
	const text = dgToPlain(
		dg,
		(cmd) => slashFormOfTextCommand.get(cmd.toLowerCase()) ?? "ip!" + cmd,
	);
	// too long for Discord's 100 characters: the first sentence is the summary
	const sentence = /^.+?[.!?](?=\s)/.exec(text)?.[0];
	if (text.length > 100 && sentence && sentence.length <= 100)
		return sentence;
	return text;
}

// the framework's slash commands, then the message context menu, in this order
const global_slash_commands: { [key: string]: NamelessAPIApplicationCommand } =
	Object.fromEntries([
		...framework.slashCommands(slashPlainText),
		...framework.messageCommands(),
	]);

/** What gets registered with Discord (for the website's slash command reference). */
export function registeredSlashCommands(): {
	[key: string]: NamelessAPIApplicationCommand;
} {
	return global_slash_commands;
}
setRegisteredSlashCommands(registeredSlashCommands);

if (Object.entries(global_slash_commands).length > 100)
	throw new Error("Max 100 slash commands");

// one process syncs the global commands: the one with shard 0
function firstShard() {
	return isFirstProcess();
}

function shouldUpdateCommandsHere() {
	if (production) return firstShard();
	return !!devCommandGuild;
}

const devCommandGuild = globalConfig.slashCommandServer;
/** The application whose commands these are: READY's, so only after a shard is ready. */
function appId(): string {
	const id = guildState.applicationId;
	if (id === undefined)
		throw new Error("no READY yet: application id unknown");
	return id;
}
async function getCommands(): Promise<d.APIApplicationCommand[]> {
	if (!shouldUpdateCommandsHere())
		throw new Error("Not supposed to update commands here");
	// always global commands (a per-guild dev command set used to live here)
	const res = await core.rest.get(Routes.applicationCommands(appId()));
	return res as d.APIApplicationCommand[];
}

async function addCommand(
	command_data: UnsubmittedAPIApplicationCommand,
): Promise<d.APIApplicationCommand> {
	if (!shouldUpdateCommandsHere())
		throw new Error("Not supposed to update commands here");
	const res = await core.rest.post(Routes.applicationCommands(appId()), {
		body: command_data,
	});
	return res as d.APIApplicationCommand;
}

async function removeCommand(command_id: string): Promise<void> {
	if (!shouldUpdateCommandsHere())
		throw new Error("Not supposed to update commands here");
	await core.rest.delete(Routes.applicationCommand(appId(), command_id));
}

function normalizeSCO(
	inv: d.APIApplicationCommandOption[],
): d.APIApplicationCommandOption[] {
	return JSON.parse(JSON.stringify(inv), (key, value) => {
		if (typeof value === "object" && value != null) {
			for (const [k, v] of Object.entries(value)) {
				if (Array.isArray(v) && v.length === 0) delete value[k];
				if (v === false) delete value[k];
				if (v == null) delete value[k];
				if (typeof v === "string") value[k] = v.trim();
			}
		}
		return value;
	});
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
	if (
		compareOptions(remote.options ?? [], local.options ?? []) ===
		"different"
	)
		return "different";
	return "same";
}

export async function start(): Promise<void> {
	// get list of global slash commands
	// update to match

	core.on(d.GatewayDispatchEvents.InteractionCreate, ({ data }) =>
		on_interaction(data),
	);

	// NOTE that this only has to be done on shard 0
	if (!shouldUpdateCommandsHere()) {
		log.info("Not updating slash commands on this shard/config");
		return;
	}

	// https://discord.com/developers/docs/interactions/application-commands#bulk-overwrite-global-application-commands
	// we can just use this now
	// > Commands that do not already exist will count toward daily application command create limits

	const current_slash_commands = await getCommands();

	// console.log("Current slash commands: ",current_slash_commands);
	// update slash commands to match global slash commands

	for (const remote of current_slash_commands) {
		// eslint-disable-next-line local/no-proto-key-lookup -- names come from Discord: the commands we registered
		const local_user = global_slash_commands[remote.name];
		if (!local_user) {
			log.info("slash commands: removing", {
				command: remote.name,
				id: remote.id,
			});
			await removeCommand(remote.id);
			continue;
		}
		const local = { ...local_user, name: remote.name };
		if (remote.type !== local.type) {
			log.info("slash commands: re-adding", {
				command: remote.name,
				id: remote.id,
			});
			await removeCommand(remote.id);
			await addCommand(local);
			continue;
		}
		if (compareCommands(remote, local) === "different") {
			log.info("slash commands: updating", {
				command: remote.name,
				id: remote.id,
			});
			await addCommand(local);
			continue;
		}
	}
	for (const [cmd_name, new_command] of Object.entries(
		global_slash_commands,
	)) {
		const cmd_full: UnsubmittedAPIApplicationCommand = {
			...new_command,
			name: cmd_name,
		};
		if (!current_slash_commands.find((csc) => csc.name === cmd_name)) {
			log.info("slash commands: adding", { command: cmd_name });
			await addCommand(cmd_full);
		}
	}
	log.info("Slash commands up to date!");
}
