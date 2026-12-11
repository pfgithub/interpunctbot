import { ownGet } from "./safekeys";
import client, { core } from "../bot";
import * as discord from "discord.js";
import { ilt, logCommand, production } from "..";
import { globalConfig } from "./config";
import Info, { MessageLike } from "./Info";
import {
	ginteractionhandler,
	gmodalhandler,
	globalCommandNS,
	globalDocs,
} from "./NewRouter";
import deepEqual from "deep-equal";
import * as d from "discord-api-types/v10";
import { registerFancylib } from "./fancy/fancyhmr";
import { textinput_handlers } from "./commands/fun/buttongames/tictactoe";
import { Routes } from "discord-api-types/v10";
import { dgToPlain } from "./parseDiscordDG";
import {
	setRegisteredSlashCommands,
	slashFormOfTextCommand,
} from "./slashforms";
import type { RawFile } from "discord.js";
import { MESSAGE_MENU_NAME, showMessageMenu } from "./messageActions";
import {
	countInvocation,
	countResult,
	isUsageResult,
	type InvocationKind,
} from "./usage";
import { log } from "./log";
import { isFirstProcess } from "./transport/edge-client";
import { framework } from "./bot/framework/runtime";
import { mergeSlashCommand } from "./bot/framework/slash";

type DistributiveOmit<T, K extends keyof any> = T extends any
	? Omit<T, K>
	: never;
type SlashCommandOptionNameless = DistributiveOmit<
	d.APIApplicationCommandBasicOption,
	"name"
>;

type NamelessAPIApplicationCommand = Omit<
	UnsubmittedAPIApplicationCommand,
	"name"
>;
type UnsubmittedAPIApplicationCommand = Omit<
	d.APIApplicationCommand,
	"id" | "application_id" | "version"
>;

export type InteractionHandled<T> = { __interaction_handled: T };
const interaction_handled: InteractionHandled<any> = {
	__interaction_handled: true,
};

export function enterSafeMode(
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

// Raw REST sends don't get the client's allowedMentions default (bot.ts), so
// default to no pings here too. A response that should ping sets its own.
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
export class InteractionHelper {
	raw_interaction: d.APIInteraction | d.APIModalSubmitInteraction;
	options: d.APIApplicationCommandInteractionDataOption[];
	private initial: InitialResponse | null = null;
	/** A handler has responded (the safeguard's defer doesn't count). */
	private answered = false;
	private auto_defer_timer: NodeJS.Timeout | undefined;

	constructor(
		raw_interaction: d.APIInteraction | d.APIModalSubmitInteraction,
	) {
		this.raw_interaction = raw_interaction;
		this.options = undefined as any;
	}

	/**
	 * A handler already responded, so Info's helpers send plain channel messages
	 * instead. Stays false after the safeguard's defer: the handler's first response
	 * then fills in the deferred message.
	 */
	get has_ackd(): boolean {
		return this.answered;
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
					await client.rest.post(route, { body: value, files });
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
							await client.rest.post(route, {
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
				await client.rest.patch(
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
						// the "thinking…" message becomes the reply
						const rest: { flags?: number } = { ...data };
						delete rest.flags;
						await client.rest.patch(
							Routes.webhookMessage(app, token, "@original"),
							{ body: rest, files },
						);
						return;
					}
					// visibility can't change after deferring: replace it
					await client.rest.delete(
						Routes.webhookMessage(app, token, "@original"),
					);
				}
				await client.rest.post(Routes.webhook(app, token), {
					body: data,
					files,
				});
				return;
			}
			case d.InteractionResponseType.Modal:
				if (initial.auto) {
					// Too slow to open the modal in time; it has to be the first response.
					await client.rest.post(Routes.webhook(app, token), {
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
			).catch((e) =>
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

	async editOriginal(value: unknown, files?: RawFile[]): Promise<void> {
		const initial = this.initial;
		if (!initial)
			throw new Error(
				"editOriginal before responding to the interaction",
			);
		this.answered = true;
		if (!(await initial.done))
			throw new Error(
				"This interaction's initial response failed; can't edit it.",
			);
		if (
			initial.type ===
			d.InteractionResponseType.DeferredChannelMessageWithSource
		)
			initial.original_filled = true;
		await client.rest.patch(
			Routes.webhookMessage(
				this.raw_interaction.application_id,
				this.raw_interaction.token,
				"@original",
			),
			{
				body: withNoPingsDefault(value),
				files,
			},
		);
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
		await client.rest.delete(
			Routes.webhookMessage(
				this.raw_interaction.application_id,
				this.raw_interaction.token,
				"@original",
			),
		);
	}
	async acceptLater(): Promise<InteractionHandled<any>> {
		await this.sendRaw({
			type: d.InteractionResponseType.DeferredChannelMessageWithSource,
		});
		return interaction_handled;
	}
	async accept(): Promise<InteractionHandled<any>> {
		await this.sendRaw({
			type: d.InteractionResponseType.ChannelMessageWithSource,
			data: {
				content: "✓",
				flags: 1 << 6,
				allowed_mentions: { parse: [] },
			},
		});
		return interaction_handled;
	}
	async reply(message: string): Promise<InteractionHandled<any>> {
		await this.sendRaw({
			type: d.InteractionResponseType.ChannelMessageWithSource,
			data: { content: message, allowed_mentions: { parse: [] } },
		});
		return interaction_handled;
	}
	async replyHiddenHideCommand(
		message: string,
		components:
			| d.APIActionRowComponent<d.APIComponentInMessageActionRow>[]
			| undefined = undefined,
	): Promise<InteractionHandled<any>> {
		await this.sendRaw({
			type: d.InteractionResponseType.ChannelMessageWithSource,
			data: {
				content: message,
				flags: 1 << 6,
				allowed_mentions: { parse: [] },
				components,
			},
		});
		return interaction_handled;
	}
	async replyModal(
		modal: d.APIModalInteractionResponseCallbackData,
	): Promise<InteractionHandled<any>> {
		await this.sendRaw({
			type: d.InteractionResponseType.Modal,
			data: modal,
		});
		return interaction_handled;
	}
}

/**
 * What an interaction is, for the usage counters (src/usage.ts): only names defined in
 * the code (unknown ones become "unknown"), never option values or custom_id data.
 */
function usageOf(
	interaction: d.APIInteraction,
): { kind: InvocationKind; name: string } | undefined {
	if (interaction.type === d.InteractionType.MessageComponent) {
		const idv = interaction.data.custom_id
			.split("|")[0]
			.replace(/^#.+?#/, "");
		return {
			kind: "component",
			name: ownGet(ginteractionhandler, idv) ? idv : "unknown",
		};
	}
	if (interaction.type === d.InteractionType.ModalSubmit)
		return { kind: "component", name: "modal" };
	if (interaction.type !== d.InteractionType.ApplicationCommand)
		return undefined; // autocomplete
	if (interaction.data.type === d.ApplicationCommandType.ChatInput) {
		let route = ownGet(slash_command_router, interaction.data.name);
		if (!route) return { kind: "slash", name: "/unknown" };
		let name = "/" + interaction.data.name;
		let options = interaction.data.options ?? [];
		while ("subcommands" in route) {
			const opt0 = options[0];
			if (
				options.length !== 1 ||
				(opt0.type !== d.ApplicationCommandOptionType.Subcommand &&
					opt0.type !==
						d.ApplicationCommandOptionType.SubcommandGroup)
			)
				break;
			const next_route: SlashCommandRoute | undefined =
				ownGet<SlashCommandRoute>(route.subcommands, opt0.name);
			if (!next_route) break;
			name += " " + opt0.name;
			route = next_route;
			options = opt0.options ?? [];
		}
		return { kind: "slash", name };
	}
	const routes: { [key: string]: unknown } =
		interaction.data.type === d.ApplicationCommandType.User
			? context_menu_command_router.user
			: context_menu_command_router.message;
	return {
		kind: "context_menu",
		name: ownGet(routes, interaction.data.name)
			? interaction.data.name
			: "unknown",
	};
}

function on_interaction(interaction: d.APIInteraction) {
	// commands and components on the new framework (src/bot/framework) handle themselves
	const handled = framework.handleInteraction(
		interaction,
		() => new InteractionHelper(interaction),
	);
	if (handled) {
		handled.catch((e) =>
			log.error("framework interaction failed", { err: e }),
		);
		return;
	}
	const usage = usageOf(interaction);
	if (usage) countInvocation(usage.kind, usage.name, interaction.guild_id);
	// Autocomplete has no helper: it's answered with choices or not at all.
	const helper =
		interaction.type === d.InteractionType.ApplicationCommandAutocomplete
			? undefined
			: new InteractionHelper(interaction);
	helper?.startAutoDefer();
	ilt(do_handle_interaction(interaction, helper), false)
		.then(async (res) => {
			if (usage)
				countResult(
					usage.kind,
					usage.name,
					res.error
						? "error"
						: isUsageResult(res.result)
							? res.result
							: "ok",
					interaction.guild_id,
				);
			if (res.error) {
				log.error("handle interaction failed", { err: res.error });
				if (!helper) return; // autocomplete: just let it load forever
				// the same helper: a followup if the handler had already responded
				await helper.replyHiddenHideCommand(
					"Uh oh! Something went wrong while handling this interaction",
				);
			}
			await helper?.finish();
		})
		.catch((e) =>
			log.error("handle interaction: error reply failed", { err: e }),
		);
}
async function handle_interaction_routed(
	info: Info,
	route_name: string,
	route: SlashCommandRoute,
	options: d.APIApplicationCommandInteractionDataOption[],
	interaction: InteractionHelper,
): Promise<unknown> {
	if ("subcommands" in route) {
		// read option
		if (options.length !== 1)
			return await info.error(
				"Expected subcommand. This should never happen.",
			);
		const opt0 = options[0];
		if (
			opt0.type !== d.ApplicationCommandOptionType.Subcommand &&
			opt0.type !== d.ApplicationCommandOptionType.SubcommandGroup
		) {
			return await info.error(
				"Expected subcommand. This should never happen.",
			);
		}
		const optnme = opt0.name;

		const next_route = ownGet<SlashCommandRoute>(route.subcommands, optnme);
		if (!next_route)
			return await info.error(
				info.tag`Subcommand ${optnme} not found. This should never happen.`,
			);

		return await handle_interaction_routed(
			info,
			optnme,
			next_route,
			opt0.options ?? [],
			interaction,
		);
	} else {
		if ("handler" in route) {
			if (
				interaction.raw_interaction.type !==
				d.InteractionType.ApplicationCommand
			) {
				return await info.error(
					"Expected a command interaction. This should never happen.",
				);
			}
			return await route.handler(
				info,
				interaction.raw_interaction,
				options,
			);
		}

		// (subcommand.options || []).map(opt => opt.value || ""
		const ns_path = route.route ?? route_name;

		const handler = globalCommandNS[ns_path];
		if (!handler)
			return await info.error(
				"Could not find handler for ns_path `" +
					ns_path +
					"`. This should never happen.",
			);

		if (!handler.config.supports_slash) {
			setTimeout(() => {
				if (interaction.has_ackd) return;
				interaction
					.accept()
					.catch((e) =>
						log.warn("Failed to accept interaction", { err: e }),
					);
			}, 200);
		}

		interaction.options = options || [];

		return handler.handler(
			[
				route.preload ?? [],
				(options || []).map((opt) =>
					"value" in opt
						? "" + opt.value || ""
						: "!!ERROR:" + opt.type + "!!",
				),
			].flat(),
			info,
		);
	}
}

// TODO update to built in discordjs stuff rather than api raw
// api raw was nice while it lasted because I didn't have to think about caches and stuff

// TODO don't do that; migrate to api raw
// potential issues: may have to worry about retry functionality and stuff

async function do_handle_interaction(
	interaction: d.APIInteraction,
	interaction_helper: InteractionHelper | undefined,
) {
	const startTime = Date.now();

	logCommand(
		interaction.guild_id,
		interaction.channel_id,
		interaction.member?.user.id ?? interaction.user?.id,
		interaction.type === d.InteractionType.ApplicationCommand
			? "/" + interaction.data.name
			: "@" + interaction.type,
	);

	if (interaction.type === d.InteractionType.ApplicationCommandAutocomplete) {
		let route = ownGet(slash_command_router, interaction.data.name);
		if (!route) return; // *do not reply to the request*
		let options = interaction.data.options ?? [];
		while ("subcommands" in route) {
			if (options.length !== 1) return; // *do not reply to the request*
			const opt0 = options[0];
			if (
				opt0.type !== d.ApplicationCommandOptionType.Subcommand &&
				opt0.type !== d.ApplicationCommandOptionType.SubcommandGroup
			)
				return; // *do not reply to the request*
			const optnme = opt0.name;

			const next_route: SlashCommandRoute | undefined =
				ownGet<SlashCommandRoute>(route.subcommands, optnme);
			if (!next_route) return; // *do not reply to the request*

			route = next_route;
			options = opt0.options ?? [];
		}

		if ("handler" in route) {
			// if no autocomplete handler: do not reply
			await route.autocompleteHandler?.(interaction, options);
		}
		return; // *do not reply*
	}

	if (!interaction_helper) throw new Error("no interaction helper");

	if (
		interaction.guild_id === undefined ||
		interaction.channel_id === undefined
	) {
		return await interaction_helper.replyHiddenHideCommand(
			"× DMs not supported.",
		);
	}

	if (
		interaction.type === d.InteractionType.MessageComponent ||
		interaction.type === d.InteractionType.ModalSubmit
	) {
		const guild = client.guilds.cache.get(interaction.guild_id)!;
		const channel = client.channels.cache.get(
			interaction.channel_id,
		)! as discord.Message["channel"];
		// @ts-expect-error
		const member = guild.members._add(interaction.member);
		let message: discord.Message | undefined;

		if (interaction.message && "type" in interaction.message) {
			// @ts-expect-error
			message = channel.messages._add(interaction.message);
		} else {
		}

		const ml_channel = message?.channel ?? channel;
		// interactions here come from guild text channels, which always are (an uncached one passes as before)
		if (ml_channel != null && !ml_channel.isSendable()) {
			return await interaction_helper.replyHiddenHideCommand(
				"× This channel is not supported.",
			);
		}
		const message_like = {
			// weird; the message is sent by interpunct but the author is set to the interactor
			channel: ml_channel,
			guild: message?.guild ?? guild,
			member: member,
			author: member.user,
			client: (message?.client ?? client) as discord.Client<true>,
			content: message?.content ?? "*no content*",
			delete: async () => {
				if (message) {
					await new Promise((r) => setTimeout(r, 10));
					await message.delete();
				}
			},
		};

		const info = new Info(message_like, {
			startTime,
			infoPerSecond: -1,
			raw_interaction: interaction_helper,
		});

		if (interaction.type === d.InteractionType.MessageComponent) {
			const data = interaction.data;

			const idv = data.custom_id.split("|")[0].replace(/^#.+?#/, "");
			const inh = ownGet(ginteractionhandler, idv);
			// note: does not check for channel view perms
			if (inh) {
				const result = await ilt(
					inh.handle(info, data.custom_id),
					"button click on " + idv,
				);
				if (result.error) {
					if (result.error.message.includes("Invalid Form Body")) {
						await info.error(
							"An internal error occured while handling this button click." +
								" Error code: `" +
								result.error.errorCode +
								"`" +
								"\n" +
								"Note: This error may " +
								"be caused by an incorrect emoji in a button. The error text is:\n" +
								"```\n" +
								result.error.message +
								"\n```",
						);
						return "error" as const;
					}
					await info.error(
						"An internal error occured while handling this button click." +
							" Error code: `" +
							result.error.errorCode +
							"`",
					);
					return "error" as const;
				}
				return result.result;
			}
			return await info.error("Unsupported button kind `" + idv + "`.");
		} else {
			const data = interaction.data;

			const value = (
				data.components?.[0] as
					d.ModalSubmitActionRowComponent | undefined
			)?.components?.[0]?.value;
			const modal_handler = ownGet(
				gmodalhandler,
				data.custom_id.split("|")[0],
			);
			if (modal_handler) {
				if (value == null)
					return await interaction_helper.replyHiddenHideCommand(
						"× No value.",
					);
				return await modal_handler.handle(info, data.custom_id, value);
			}
			const handler = textinput_handlers.get(data.custom_id);
			if (!handler) {
				return await interaction_helper.replyHiddenHideCommand(
					"× Modal expired.",
				);
			}
			if (value == null) {
				return await interaction_helper.replyHiddenHideCommand(
					"× No value.",
				);
			}

			return handler(value, info);
		}
	} else if (interaction.type !== d.InteractionType.ApplicationCommand) {
		return await interaction_helper.replyHiddenHideCommand(
			"× Interaction not supported.",
		);
	}

	const data = interaction.data;

	// construct an info object
	const guild = client.guilds.cache.get(interaction.guild_id)!;
	const channel = client.channels.cache.get(
		interaction.channel_id,
	)! as discord.Message["channel"];
	// @ts-expect-error
	const member = guild.members._add(interaction.member);
	// interactions here come from guild text channels, which always are (an uncached one passes as before)
	if (channel != null && !channel.isSendable()) {
		return await interaction_helper.replyHiddenHideCommand(
			"× This channel is not supported.",
		);
	}

	const mlike: MessageLike = {
		channel,
		guild,
		member,
		author: member.user,
		client: client as discord.Client<true>,
		content: "*no content*",
		delete: async () => {
			// nothing to do.
		},
	};
	const info = new Info(mlike, {
		startTime,
		infoPerSecond: -1,
		raw_interaction: interaction_helper,
	});

	const my_channel_perms = info.myChannelPerms!;
	if (!my_channel_perms.has("ViewChannel")) {
		return await interaction_helper.replyHiddenHideCommand(
			"Commands cannot be used in this channel because I don't have permission to see it.",
		);
	}

	// if(interaction.data.type === d.ApplicationCommandType.User) {
	// 	context_menu_command_router.user[];
	// }

	if (interaction.data.type === d.ApplicationCommandType.User) {
		// eslint-disable-next-line local/no-proto-key-lookup -- names come from Discord: the commands we registered
		const route = context_menu_command_router.user[interaction.data.name];
		if (!route)
			return await interaction_helper.replyHiddenHideCommand(
				"× Unsupported interaction / This command should not exist",
			);
		return await route.handler(info, {
			user: interaction.data.resolved.users[interaction.data.target_id],
			member: interaction.data.resolved.members?.[
				interaction.data.target_id
			],
			interaction: interaction as d.APIUserApplicationCommandInteraction,
		});
	}
	if (interaction.data.type === d.ApplicationCommandType.Message) {
		const route = ownGet(
			context_menu_command_router.message,
			interaction.data.name,
		);
		if (!route)
			return await interaction_helper.replyHiddenHideCommand(
				"× Unsupported interaction / This command should not exist",
			);
		return await route.handler(info, {
			message:
				interaction.data.resolved.messages[interaction.data.target_id],
			interaction:
				interaction as d.APIMessageApplicationCommandInteraction,
		});
	}
	if (interaction.data.type !== d.ApplicationCommandType.ChatInput) {
		return await interaction_helper.replyHiddenHideCommand(
			"× This type of command is not yet supported.",
		);
	}

	const route = ownGet(slash_command_router, data.name);
	if (!route)
		return await info.error(
			"Unsupported interaction / This command should not exist.",
		);

	return await handle_interaction_routed(
		info,
		data.name,
		route,
		interaction.data.options || [],
		interaction_helper,
	);
}

type SlashCommandRouteBottomLevelAutomatic = {
	route?: string;
	preload?: string;
	description?: string; // if no description is specified, it will be chosen from the route
	args?: { [key: string]: SlashCommandOptionNameless };
	args_raw?: d.APIApplicationCommandBasicOption[];
	arg_stringifier?: (
		args: d.APIApplicationCommandInteractionDataOption[],
	) => string;
};
export type SlashCommandRouteBottomLevelCallback = {
	handler: (
		info: Info,
		interaction: d.APIApplicationCommandInteraction,
		options: d.APIApplicationCommandInteractionDataOption[],
	) => Promise<void>;
	description: string;
	args?: { [key: string]: SlashCommandOptionNameless };
	args_raw?: d.APIApplicationCommandBasicOption[];

	autocompleteHandler?:
		| null
		| ((
				interaction: d.APIApplicationCommandAutocompleteInteraction,
				options: d.APIApplicationCommandInteractionDataOption[],
		  ) => Promise<void>);
};

type SlashCommandRouteBottomLevel =
	| SlashCommandRouteBottomLevelAutomatic
	| SlashCommandRouteBottomLevelCallback;
type SlashCommandRouteSubcommand = {
	description: string;
	subcommands:
		| { [key: string]: SlashCommandRouteBottomLevel }
		| { [key: string]: SlashCommandRouteSubcommand };
};
type SlashCommandRoute =
	SlashCommandRouteBottomLevel | SlashCommandRouteSubcommand;

const opt = {
	oneOf(
		description: string,
		choices: { [key: string]: string },
	): SlashCommandOptionNameless {
		if (description.length > 100) throw new Error("max 100 len desc");
		return {
			type: d.ApplicationCommandOptionType.String,
			description,
			required: true,
			choices: Object.entries(choices).map(([value, key]) => ({
				name: key,
				value,
			})),
		};
	},
	channel(description: string): SlashCommandOptionNameless {
		if (description.length > 100) throw new Error("max 100 len desc");
		return { type: 7, description, required: true };
	},
	string(description: string): SlashCommandOptionNameless {
		if (description.length > 100) throw new Error("max 100 len desc");
		return { type: 3, description, required: true };
	},
	// boolean is not necessary, oneOf is better in almost every case.
	integer(description: string): SlashCommandOptionNameless {
		if (description.length > 100) throw new Error("max 100 len desc");
		return { type: 4, description, required: true };
	},
	user(description: string): SlashCommandOptionNameless {
		if (description.length > 100) throw new Error("max 100 len desc");
		return { type: 6, description, required: true };
	},
	role(description: string): SlashCommandOptionNameless {
		if (description.length > 100) throw new Error("max 100 len desc");
		return { type: 8, description, required: true };
	},
	// TODO update when discord adds multiline support
	multiline(description: string): SlashCommandOptionNameless {
		if (description.length > 100) throw new Error("max 100 len desc");
		return { type: 3, description, required: true };
	},
	optional(scon: SlashCommandOptionNameless): SlashCommandOptionNameless {
		return { ...scon, required: false };
	},
};

export type SlashCommandRouter = { [key: string]: SlashCommandRoute };

const slash_command_router: SlashCommandRouter = {
	test: {},
	ping: {},
	help: {
		args: {
			command: opt.optional(opt.string("Command/page to get help for")),
		},
	},
	play: {
		description: "Play a game",
		subcommands: {
			tictactoe: {},
			checkers: {},
			circlegame: {},
			papersoccer: {},
			ultimatetictactoe: {},
			infinitetictactoe: {},
			connect4: {},
			trivia: {},
			randomword: {
				args: {
					custom_word: opt.optional(
						opt.string("A custom word. Costs 5 trophies."),
					),
				},
			},
			goi: {},
		},
	},
	set: {
		description: "Configure bot",
		subcommands: {
			prefix: {
				args: { to: opt.string("the new bot prefix. default is ip!") },
			},
			fun: {
				args: {
					to: opt.oneOf("allow or deny fun", {
						enable: "On",
						disable: "Off",
					}),
				},
			},
			show_errors: {
				route: "set showerrors",
				args: {
					to: opt.oneOf("who to show errors to", {
						always: "Everyone",
						admins: "Admins",
						never: "Hidden",
					}),
				},
			},
			show_unknown_command: {
				route: "set showunknowncommand",
				args: {
					to: opt.oneOf("who to show unknown command messages to", {
						always: "Everyone",
						admins: "Admins",
						never: "Hidden",
					}),
				},
			},
			manage_bot_role: {
				route: "set managebotrole",
				args: { to: opt.role("Bot manager role") },
			},
		},
	},
	msgs: {
		description: "Configure messages",
		subcommands: {
			user_join: {
				description: "Set/remove join message",
				subcommands: {
					set: {
						route: "messages set welcome",
						args: {
							channel: opt.channel(
								"Channel to send join messages in",
							),
							message: opt.multiline(
								"Join message. Mention or Name in curly brackets is replaced by the joiner.",
							),
						},
					},
					off: { route: "messages remove welcome" },
				},
			},
			user_leave: {
				description: "Set/remove leave message",
				subcommands: {
					set: {
						route: "messages set goodbye",
						args: {
							channel: opt.channel(
								"Channel to send leave messages in",
							),
							message: opt.multiline(
								"Leave message. Mention or Name in curly brackets is replaced by the leaver.",
							),
						},
					},
					off: { route: "messages remove goodbye" },
				},
			},
			pinbottom: {
				args: {
					channel: opt.channel("Channel to pin the message in"),
					message: opt.optional(opt.multiline("Message to pin")),
				},
			},
			// the message tools; they answer with a modal (send, edit) or privately (source)
			send: {
				route: "sendmsg",
				description:
					"Write a message in an editor; I send it in this channel",
			},
			edit: {
				route: "editmsg",
				description: "Edit one of my messages in an editor",
				args: {
					message_link: opt.string(
						"Link to one of my messages (Copy Message Link)",
					),
				},
			},
			source: {
				route: "viewmsgsource",
				description:
					"Get a message's source markdown, as a file only you see",
				args: {
					message_link: opt.string(
						"Link to the message (Copy Message Link)",
					),
				},
			},
		},
	},
	slowmode: {
		description: "Configure slowmode",
		subcommands: {
			set: {
				route: "slowmode set",
				args: {
					channel: opt.channel("Channel to set slowmode in"),
					duration: opt.string(
						"How long to set slowmode. Min: 1s, Max: 6h",
					),
				},
			},
		},
	},
	purge: {
		args: { count: opt.integer("Number of messages to purge") },
	},
	ticket: {
		description: "Configure tickets",
		subcommands: {
			setup: {
				route: "help",
				preload: "ticket setup",
				description: "Get help setting up tickets",
			},
			category: {
				route: "ticket category",
				args: { category: opt.channel("Category to use tickets in") },
			},
			invitation: {
				route: "ticket invitation",
				args: {
					message_link: opt.string("Link to the invitation message"),
				},
			},
			welcome: {
				route: "ticket welcome",
				args: {
					message: opt.optional(
						opt.string(
							"The message (Mention and Name in curly brackets work). Leave empty to unset.",
						),
					),
				},
			},
			logs_transcripts: {
				route: "ticket transcripts",
				args: {
					log_channel: opt.channel(
						"Channel for immediate transcripts of every message sent in a ticket",
					),
				},
			},
			ping: {
				route: "ticket ping",
				args: {
					who: opt.string(
						"Who to ping after someone says something in their ticket",
					),
				},
			},
			autoclose: {
				route: "ticket autoclose",
				args: {
					time: opt.string(
						"How long until the ticket is auto closed. Eg: 15 min. Use 0s to disable.",
					),
				},
			},
			deletetime: {
				route: "ticket deletetime",
				args: {
					time: opt.string(
						"How long from trash can to gone ticket. Default: 1 min",
					),
				},
			},
			diagnose: { route: "ticket diagnose" },
			creatorcanclose: {
				route: "ticket creatorcanclose",
				args: {
					can: opt.oneOf("Can close?", { yes: "Yes", no: "No" }),
				},
			},
			dmonclose: {
				route: "ticket dmonclose",
				args: {
					dm: opt.oneOf("DM creator on close?", {
						yes: "Yes",
						no: "No",
					}),
				},
			},
			disable: { route: "ticket disable" },
		},
	},
	// // this will require a rework of autodelete
	// autodelete: {
	//     description: "Configure autodelete",
	//     subcommands: {
	//         add: {
	//             description: "Add an autodelete rule",
	//             subcommands: {
	//                 prefix: {args: {delete_time: opt.string("How long to wait before deleting the message. eg 100ms or 1h"), prefix: opt.string("Delete all messages starting with this prefix")}},
	//                 user: {args: {delete_time: opt.string("How long to wait before deleting the message. eg 100ms or 1h"), user: opt.user("Delete all messages from this user")}},
	//                 channel: {args: {delete_time: opt.string("How long to wait before deleting the message. eg 100ms or 1h"), channel: opt.user("Delete all messages in this channel")}},
	//                 role: {args: {delete_time: opt.string("How long to wait before deleting the message. eg 100ms or 1h"), channel: opt.role("Delete all messages from users with this role")}},
	//             },
	//         },
	//     }
	// },
	rank: {
		args: {
			who: opt.user("Who to rank"),
			ranks: opt.string("What ranks to give. Comma separated list."),
		},
	},
	quickrank: {
		description: "Quickrank config",
		subcommands: {
			list: { route: "quickrank list" },
			add: {
				description: "add quickrank",
				subcommands: {
					named: {
						route: "quickrank add named",
						args: {
							name: opt.string("The name for /rank"),
							role: opt.role("Role to give"),
						},
						// TODO arg parser needs to be updated to do options better for slash commands
					},
					reaction: {
						route: "quickrank add reaction",
						args: {
							reaction: opt.string("An emoji from your server"),
							role: opt.role("Role to give"),
						},
					},
					provides: {
						route: "quickrank add provides",
						args: {
							role1: opt.role("Role"),
							role2: opt.role(
								"Role to give automatically when role1 is given",
							),
						},
					},
					// should provides happen on role change events too?
				},
			},
			remove: {
				route: "quickrank remove role",
				args: { role: opt.role("Role to remove from quickrank") },
			},
			set: {
				description: "set quickrank",
				subcommands: {
					role: {
						route: "quickrank set role",
						args: {
							role: opt.role(
								"Role of people who can bypass quickrank",
							),
						},
					},
				},
			},
		},
	},
	command: {
		description: "manage custom commands",
		subcommands: {
			add: {
				route: "command add",
				args: {
					name: opt.string("Command name"),
					message: opt.string("What to say when the command is used"),
				},
			},
			remove: {
				route: "command remove",
				args: { name: opt.string("Command name") },
			},
			list: { route: "command list" },
		},
	},
	button: {
		description: "create buttons",
		subcommands: {
			role: {
				route: "grantrolebtn",
				args: {
					name: opt.string("Button text"),
					role: opt.role("Role to give"),
				},
			},
		},
	},
	panel: {
		description: "create button panels",
		subcommands: {
			new: { route: "newpanel" },
			edit: {
				route: "editpanel",
				args: { name: opt.optional(opt.string("Panel name")) },
			},
			send: {
				route: "sendpanel",
				args: { name: opt.optional(opt.string("Panel name")) },
			},
		},
	},
	give: {
		// TODO: give these default_permission 0 and only give permission when needed.
		// also: link to them with slash command mentions.
		// > except admins
		// this is annoying. how do we disable a command for admins too?
		// - we could make them guild commands and add/remove them when needed. doesn't seem right though.
		description: "only use these when prompted",
		subcommands: {
			text: { route: "givetext", args: { text: opt.string("Text") } },
			role: { route: "giverole", args: { role: opt.role("Role") } },
			emoji: { route: "giveemoji", args: { emoji: opt.string("Emoji") } },
		},
	},
};

type ContextMenuCommand<T> = {
	handler: (info: Info, a: T) => Promise<void>;
};

export type ContextMenuCommandRouter = {
	user: {
		[key: string]: ContextMenuCommand<{
			user: d.APIUser;
			member: d.APIInteractionDataResolvedGuildMember | undefined;
			interaction: d.APIUserApplicationCommandInteraction;
		}>;
	};
	message: {
		[key: string]: ContextMenuCommand<{
			message: d.APIMessage;
			interaction: d.APIMessageApplicationCommandInteraction;
		}>;
	};
};

const context_menu_command_router: ContextMenuCommandRouter = {
	user: {},
	message: {
		// the only message command: a menu of what applies (src/messageActions.ts)
		[MESSAGE_MENU_NAME]: {
			handler: async (info, { message }) =>
				await showMessageMenu(info, message),
		},
	},
};

registerFancylib(context_menu_command_router, slash_command_router);

const global_slash_commands: { [key: string]: NamelessAPIApplicationCommand } =
	{};

function collectSlashForms(
	prefix: string,
	router: { [key: string]: SlashCommandRoute },
) {
	for (const [name, route] of Object.entries(router)) {
		const path = (prefix ? prefix + " " : "/") + name;
		if ("subcommands" in route) {
			collectSlashForms(path, route.subcommands);
		} else if (!("handler" in route) && !route.preload) {
			const textName = route.route ?? name;
			if (!slashFormOfTextCommand.has(textName))
				slashFormOfTextCommand.set(textName, path);
		}
	}
}
collectSlashForms("", slash_command_router);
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

function createBottomLevelCommand(
	cmdname: string,
	cmddata: SlashCommandRouteBottomLevel,
): Omit<UnsubmittedAPIApplicationCommand, "type" | "options"> & {
	options: d.APIApplicationCommandBasicOption[];
} {
	let docs_desc = "error; no description provided";
	if ("handler" in cmddata) {
		// nothing to do
	} else {
		const base_command_name = cmddata.route ?? cmdname;
		const base_command = globalCommandNS[base_command_name];
		if (!base_command)
			throw new Error("Undefined command `" + base_command_name + "`");
		const base_command_docs = globalDocs[base_command.docsPath];
		docs_desc = slashPlainText(base_command_docs.summaries.description);
	}

	if (cmddata.description && cmddata.description.length > 100)
		throw new Error("max length 100");
	let final_desc = cmddata.description ?? docs_desc;
	if (final_desc.length > 100) final_desc = final_desc.substr(0, 99) + "…";

	return {
		// type: d.ApplicationCommandType.ChatInput,
		name: cmdname,
		description: final_desc,
		options: [
			...Object.entries(cmddata.args ?? {}).map(
				([optname, optvalue]): d.APIApplicationCommandBasicOption => {
					return { ...optvalue, name: optname };
				},
			),
			...(cmddata.args_raw ?? []),
		],
		default_member_permissions: null,
	};
}

for (const [cmdname, cmddata] of Object.entries(slash_command_router)) {
	if ("subcommands" in cmddata) {
		if (Object.entries(cmddata.subcommands).length > 25)
			throw new Error("Max 25 subcommands");
		global_slash_commands[cmdname] = {
			type: d.ApplicationCommandType.ChatInput,
			description: cmddata.description,
			default_member_permissions: null,
			options: Object.entries(cmddata.subcommands).map(
				([scname, scdata_raw]): d.APIApplicationCommandOption => {
					const scdata = scdata_raw as
						| SlashCommandRouteBottomLevel
						| SlashCommandRouteSubcommand;
					if ("subcommands" in scdata) {
						if (Object.entries(scdata.subcommands).length > 25)
							throw new Error("Max 25 subsubcommands");
						return {
							type: d.ApplicationCommandOptionType
								.SubcommandGroup,
							name: scname,
							description: scdata.description,
							options: Object.entries(scdata.subcommands).map(
								([
									sscname,
									sscdata_raw,
								]): d.APIApplicationCommandSubcommandOption => {
									if ("subcommands" in sscdata_raw)
										throw new Error("too nested!");
									const sscdata =
										sscdata_raw as SlashCommandRouteBottomLevel;
									return {
										type: d.ApplicationCommandOptionType
											.Subcommand,
										...createBottomLevelCommand(
											sscname,
											sscdata,
										),
									};
								},
							),
						};
					} else {
						return {
							type: d.ApplicationCommandOptionType.Subcommand,
							...createBottomLevelCommand(scname, scdata),
						};
					}
				},
			),
		};
		continue;
	}
	global_slash_commands[cmdname] = {
		type: d.ApplicationCommandType.ChatInput,
		...createBottomLevelCommand(cmdname, cmddata),
	};
}
for (const [cmdname] of Object.entries(context_menu_command_router.user)) {
	global_slash_commands[cmdname] = {
		type: d.ApplicationCommandType.User,
		description: "",
		default_member_permissions: null,
	};
}
for (const [cmdname] of Object.entries(context_menu_command_router.message)) {
	global_slash_commands[cmdname] = {
		type: d.ApplicationCommandType.Message,
		description: "",
		default_member_permissions: null,
	};
}

// framework commands, merged into old groups of the same name while features are ported
for (const [name, payload] of framework.slashCommands(slashPlainText)) {
	const old = ownGet(global_slash_commands, name);
	global_slash_commands[name] = old
		? mergeSlashCommand(name, old, payload)
		: payload;
}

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
async function getCommands(): Promise<d.APIApplicationCommand[]> {
	if (!shouldUpdateCommandsHere())
		throw new Error("Not supposed to update commands here");
	// always global commands (a per-guild dev command set used to live here)
	const res = await client.rest.get(
		Routes.applicationCommands(client.user!.id),
	);
	return res as d.APIApplicationCommand[];
}

async function addCommand(
	command_data: UnsubmittedAPIApplicationCommand,
): Promise<d.APIApplicationCommand> {
	if (!shouldUpdateCommandsHere())
		throw new Error("Not supposed to update commands here");
	const res = await client.rest.post(
		Routes.applicationCommands(client.user!.id),
		{
			body: command_data,
		},
	);
	return res as d.APIApplicationCommand;
}

async function removeCommand(command_id: string): Promise<void> {
	if (!shouldUpdateCommandsHere())
		throw new Error("Not supposed to update commands here");
	await client.rest.delete(
		Routes.applicationCommand(client.user!.id, command_id),
	);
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
	if (deepEqual(normalizeSCO(local), normalizeSCO(remote), { strict: false }))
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
		(remote.default_permission ?? true) !==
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
