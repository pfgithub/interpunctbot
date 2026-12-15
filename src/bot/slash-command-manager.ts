// Interactions and the slash command registrations. Every command, component and modal is
// the command framework's (src/bot/framework); this file answers the interactions it has
// no handler for, gives it the InteractionHelper that responds to one, and keeps the
// commands registered with Discord in sync with the framework's.

import type { Bot } from "./app";
import { ilt, logCommand, production } from "../lib/errors";
import { discordErrorCode } from "../observability/report-error";
import { snowflakeTime } from "../lib/snowflake";
import { globalConfig } from "../config";
import { isDeepStrictEqual } from "node:util";
import * as d from "discord-api-types/v10";
import { slashPlainText } from "../docs/dg";
import type { RawFile } from "@discordjs/rest";
import {
	countInvocation,
	countResult,
	type InvocationKind,
} from "../observability/command-usage";
import { log } from "../observability/log";
import { isFirstProcess } from "../transport/edge-client";
import {
	setCommandIdRefresh,
	setCommandIds,
	slashMentionMarkdown,
} from "./slash-mentions";
import { interactionChannelId } from "./framework/interactions";
import { internalErrorText, MARKERS, newErrorCode } from "./framework/errors";

type NamelessAPIApplicationCommand = Omit<
	UnsubmittedAPIApplicationCommand,
	"name"
>;
type UnsubmittedAPIApplicationCommand = Omit<
	d.APIApplicationCommand,
	"id" | "application_id" | "version"
>;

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
	originalFilled: boolean;
};

/** Defer an unanswered interaction this long after we got it (Discord's limit is 3 s from its creation). */
const AUTO_DEFER_AFTER_RECEIVED_MS = 2000;
const AUTO_DEFER_AFTER_CREATED_MS = 2500;

function isEphemeralResponse(value: InteractionResponse): boolean {
	const data =
		"data" in value
			? (value.data as { flags?: number } | undefined)
			: undefined;
	return ((data?.flags ?? 0) & d.MessageFlags.Ephemeral) !== 0;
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
	rawInteraction: d.APIInteraction | d.APIModalSubmitInteraction;
	private initial: InitialResponse | null = null;
	/** A handler has responded (the safeguard's defer doesn't count). */
	private answered = false;
	private autoDeferTimer: NodeJS.Timeout | undefined;

	constructor(
		private readonly rest: Bot["rest"],
		rawInteraction: d.APIInteraction | d.APIModalSubmitInteraction,
	) {
		this.rawInteraction = rawInteraction;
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
		let refused: Error | undefined;
		const initial: InitialResponse = {
			type: value.type,
			ephemeral: isEphemeralResponse(value),
			auto,
			done: (async () => {
				try {
					await this.rest.call(
						"POST /interactions/:interaction/:token/callback",
						{
							params: {
								interaction: this.rawInteraction.id,
								token: this.rawInteraction.token,
							},
							body: value,
							files,
						},
					);
					return true;
				} catch (e) {
					if (discordErrorCode(e) === 40060) return true; // someone (a REST retry) already did
					await ilt(
						Promise.reject(e as Error),
						"interaction sendraw",
					);
					// Discord refused the body (Invalid Form Body): the interaction is still
					// unanswered, so the handler's error path can answer it
					if (discordErrorCode(e) === 50035)
						refused = e instanceof Error ? e : new Error(String(e));
					return false;
				}
			})(),
			originalFilled: false,
		};
		this.initial = initial;
		const ok = await initial.done;
		if (!ok && refused !== undefined) {
			this.initial = null;
			this.answered = false;
			throw refused;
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
		const webhook = {
			app: this.rawInteraction.application_id,
			token: this.rawInteraction.token,
		};
		const original = { ...webhook, message: "@original" };
		switch (value.type) {
			case d.InteractionResponseType.DeferredChannelMessageWithSource:
			case d.InteractionResponseType.DeferredMessageUpdate:
				return; // already answered
			case d.InteractionResponseType.UpdateMessage: {
				if (
					initial.type ===
					d.InteractionResponseType.DeferredChannelMessageWithSource
				)
					initial.originalFilled = true;
				await this.rest.call(
					"PATCH /webhooks/:app/:token/messages/:message",
					{
						params: original,
						body: withNoPingsDefault(value.data ?? {}),
						files,
					},
				);
				return;
			}
			case d.InteractionResponseType.ChannelMessageWithSource: {
				const data = withNoPingsDefault(value.data ?? {});
				if (
					initial.type ===
						d.InteractionResponseType
							.DeferredChannelMessageWithSource &&
					!initial.originalFilled
				) {
					initial.originalFilled = true;
					if (isEphemeralResponse(value) === initial.ephemeral) {
						// the "thinking…" message becomes the reply; its edit takes only
						// IS_COMPONENTS_V2 of the flags (a layout reply sets it here)
						const rest: { flags?: number } = { ...data };
						if ((rest.flags ?? 0) & d.MessageFlags.IsComponentsV2)
							rest.flags = d.MessageFlags.IsComponentsV2;
						else delete rest.flags;
						await this.rest.call(
							"PATCH /webhooks/:app/:token/messages/:message",
							{ params: original, body: rest, files },
						);
						return;
					}
					// visibility can't change after deferring: replace it
					await this.rest.call(
						"DELETE /webhooks/:app/:token/messages/:message",
						{ params: original },
					);
				}
				await this.rest.call("POST /webhooks/:app/:token", {
					params: webhook,
					body: data,
					files,
				});
				return;
			}
			case d.InteractionResponseType.Modal:
				if (initial.auto) {
					// Too slow to open the modal in time; it has to be the first response.
					await this.rest.call("POST /webhooks/:app/:token", {
						params: webhook,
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
			snowflakeTime(this.rawInteraction.id) + AUTO_DEFER_AFTER_CREATED_MS,
		);
		const tick = () => {
			this.autoDeferTimer = undefined;
			if (this.initial) return;
			const left = deadline - Date.now();
			// short steps: under 1 s, so test harness timer scaling leaves them alone
			if (left > 0) {
				this.autoDeferTimer = setTimeout(tick, Math.min(left, 500));
				return;
			}
			const i = this.rawInteraction;
			const updatesMessage =
				i.type === d.InteractionType.MessageComponent ||
				(i.type === d.InteractionType.ModalSubmit && i.message != null);
			this.sendInitial(
				{
					type: updatesMessage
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
		if (this.autoDeferTimer) clearTimeout(this.autoDeferTimer);
		this.autoDeferTimer = undefined;
		const initial = this.initial;
		if (!initial || !initial.auto || this.answered) return;
		if (
			initial.type !==
				d.InteractionResponseType.DeferredChannelMessageWithSource ||
			initial.originalFilled
		)
			return;
		if (!(await initial.done)) return;
		initial.originalFilled = true;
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
			initial.originalFilled = true;
		await this.rest.call("DELETE /webhooks/:app/:token/messages/:message", {
			params: {
				app: this.rawInteraction.application_id,
				token: this.rawInteraction.token,
				message: "@original",
			},
		});
	}
	/** An ephemeral reply that pings no one. */
	async replyHiddenHideCommand(message: string): Promise<void> {
		await this.sendRaw({
			type: d.InteractionResponseType.ChannelMessageWithSource,
			data: {
				content: message,
				flags: d.MessageFlags.Ephemeral,
				allowed_mentions: { parse: [] },
			},
		});
	}
}

/**
 * An interaction no framework handler takes, for the usage counters (src/observability/command-usage.ts):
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

type Deps = Pick<Bot, "core" | "rest" | "guildState" | "framework">;

function onInteraction(bot: Deps, interaction: d.APIInteraction) {
	// commands and components on the framework (src/bot/framework) handle themselves
	const handled = bot.framework.handleInteraction(
		interaction,
		() => new InteractionHelper(bot.rest, interaction),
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
	const helper = new InteractionHelper(bot.rest, interaction);
	helper.startAutoDefer();
	ilt(answerUnknown(bot.guildState, interaction, helper), false)
		.then(async (res) => {
			if (usage)
				countResult(
					usage.kind,
					usage.name,
					res.error ? "error" : "ok",
					interaction.guild_id,
				);
			if (res.error) {
				const code = newErrorCode();
				log.error("handle interaction failed", {
					err: res.error,
					error_code: code,
				});
				// the same helper: a followup if it had already responded
				await helper.replyHiddenHideCommand(
					ERROR + internalErrorText(code),
				);
			}
			await helper.finish();
		})
		.catch((e: unknown) =>
			log.error("handle interaction: error reply failed", { err: e }),
		);
}

const ERROR = MARKERS.error[0] + " ";
/** A button or other press from something the bot no longer has */
const GONE =
	"I don't have this button anymore, so it does nothing. Use the command again to get new buttons.";

/** The answer to an interaction nothing handles: a button, modal or command that's gone. */
async function answerUnknown(
	guildState: Bot["guildState"],
	i: d.APIInteraction,
	helper: InteractionHelper,
): Promise<void> {
	const hidden = (text: string) => helper.replyHiddenHideCommand(text);
	const channelId = interactionChannelId(i);
	if (i.guild_id === undefined || channelId === undefined)
		return await hidden(
			"This only works in a server. Use it in a server channel where I am.",
		);
	if (i.type === d.InteractionType.MessageComponent) {
		// split always returns at least one part
		const kind = i.data.custom_id.split("|")[0]!.replace(/^#.+?#/, "");
		log.info("interaction: unknown button", { kind });
		return await hidden(ERROR + GONE);
	}
	if (i.type === d.InteractionType.ModalSubmit)
		return await hidden(
			ERROR +
				"This form is out of date. Open it again from its button or command.",
		);
	if (i.type !== d.InteractionType.ApplicationCommand)
		return await hidden(ERROR + GONE);
	// unknown: let it through, as the framework does
	const perms = guildState.botPermissionsFor(channelId);
	if (
		perms !== undefined &&
		(perms & d.PermissionFlagsBits.ViewChannel) === 0n
	)
		return await hidden(
			"I can't see this channel, so I can't answer here. Give my role the **View Channel** permission in this channel's permissions, then try again.",
		);
	// a command that was removed: Discord can show it for a while after
	return await hidden(
		ERROR +
			"This command no longer exists. To see the commands, use " +
			slashMentionMarkdown("help") +
			".",
	);
}
export type SlashCommandList = {
	[name: string]: NamelessAPIApplicationCommand;
};

/** What gets registered with Discord: the framework's slash commands, then the message context menu, in this order. */
export function slashCommandList(
	framework: Bot["framework"],
): SlashCommandList {
	const list = Object.fromEntries<NamelessAPIApplicationCommand>([
		...framework.slashCommands(slashPlainText),
		...framework.messageCommands(),
	]);
	if (Object.entries(list).length > 100)
		throw new Error("Max 100 slash commands");
	return list;
}

/**
 * Whether this process syncs the (global) slash commands: in production the first bot
 * process; in development only when the config sets `syncSlashCommands`.
 */
function shouldUpdateCommandsHere() {
	if (production) return isFirstProcess();
	return globalConfig.syncSlashCommands;
}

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

/** Answer interactions (through the framework). */
export function listenForInteractions(bot: Deps): void {
	bot.core.on(d.GatewayDispatchEvents.InteractionCreate, ({ data }) =>
		onInteraction(bot, data),
	);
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
