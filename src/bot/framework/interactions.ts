// Interactions for framework handlers: slash commands and their autocomplete, and presses
// of element and route components and modals. Finds the handler, checks `requires`, reads
// the arguments, runs it, sends its Response, counts it, and reports what it didn't expect.

import * as d from "discord-api-types/v10";
import { ArgError } from "./args";
import type { Command } from "./command";
import { makeCtx, type Ctx, type Runtime, type Surface } from "./context";
import { usageErrorText } from "./docs";
import {
	parseCustomId,
	pressElement,
	inactive,
	type AnyElement,
} from "./elements";
import {
	INTERACTION_INTERNAL_ERROR,
	UserError,
	interactionErrorText,
	newErrorCode,
	type ErrorStyle,
} from "./errors";
import type { Registry } from "./feature";
import { Text, message, raw, wireMessage, wireModal } from "./message";
import { checkRequires } from "./requires";
import type { Response } from "./response";
import type { AnyRoute } from "./routes";
import { usageName } from "./usage";
import type { UsageResult } from "../../usage";
import { log } from "../../log";
import { ownGet } from "../../safekeys";

/**
 * Answers one interaction (SlashCommandManager.ts InteractionHelper): the first sendRaw is
 * the initial response, later ones become followups or edits of it, and it defers by
 * itself if nothing answered within ~2 s.
 */
export interface Responder {
	sendRaw(value: d.APIInteractionResponse): Promise<void>;
	startAutoDefer(): void;
	finish(): Promise<void>;
}

type Option = d.APIApplicationCommandInteractionDataOption;

type Target =
	| { kind: "slash"; command: Command; path: string[]; options: Option[] }
	| { kind: "element"; element: AnyElement; customId: string }
	| { kind: "route"; route: AnyRoute; parts: string[] }
	/** an element custom_id of a kind that no longer exists */
	| { kind: "stale" };

/** A slash command's words and the options of the subcommand that was used. */
function slashLeaf(data: d.APIChatInputApplicationCommandInteractionData): {
	path: string[];
	options: Option[];
} {
	const path = [data.name];
	let options = data.options ?? [];
	for (;;) {
		const [first] = options;
		if (
			options.length !== 1 ||
			(first.type !== d.ApplicationCommandOptionType.Subcommand &&
				first.type !== d.ApplicationCommandOptionType.SubcommandGroup)
		)
			return { path, options };
		path.push(first.name);
		options = first.options ?? [];
	}
}

/** The framework handler for this interaction, if it has one. */
export function findTarget(
	registry: Registry,
	i: d.APIInteraction,
): Target | undefined {
	if (
		(i.type === d.InteractionType.ApplicationCommand ||
			i.type === d.InteractionType.ApplicationCommandAutocomplete) &&
		i.data.type === d.ApplicationCommandType.ChatInput
	) {
		const { path, options } = slashLeaf(
			i.data as d.APIChatInputApplicationCommandInteractionData,
		);
		const command = registry.slash.get(path.join(" "));
		return command && { kind: "slash", command, path, options };
	}
	if (
		i.type !== d.InteractionType.MessageComponent &&
		i.type !== d.InteractionType.ModalSubmit
	)
		return undefined;
	const customId = i.data.custom_id;
	const press = parseCustomId(customId);
	if (press) {
		const element = registry.elements.get(press.kind);
		return element
			? { kind: "element", element, customId }
			: { kind: "stale" };
	}
	const [prefix, ...parts] = customId.split("|");
	const route = registry.routes.get(prefix);
	return route && { kind: "route", route, parts };
}

/** A select's values, or a modal's fields in order. */
function inputsOf(i: d.APIInteraction): string[] {
	if (i.type === d.InteractionType.MessageComponent)
		return "values" in i.data ? i.data.values : [];
	if (i.type !== d.InteractionType.ModalSubmit) return [];
	return i.data.components.flatMap((row) =>
		"components" in row
			? row.components.flatMap((c) => ("value" in c ? [c.value] : []))
			: [],
	);
}

export async function handleInteraction(
	registry: Registry,
	runtime: Runtime,
	i: d.APIInteraction,
	target: Target,
	responder: Responder,
): Promise<void> {
	if (i.type === d.InteractionType.ApplicationCommandAutocomplete) {
		if (target.kind === "slash")
			await autocomplete(target.command, target.options, responder);
		return; // anything else: no answer, as for the old commands
	}
	const guildId = i.guild_id;
	const surface: Surface =
		target.kind === "slash"
			? "slash"
			: i.type === d.InteractionType.ModalSubmit
				? "modal"
				: "component";
	const [kind, name] =
		target.kind === "slash"
			? (["slash", usageName.slash(target.path)] as const)
			: surface === "modal"
				? (["component", usageName.modal] as const)
				: target.kind === "element"
					? ([
							"component",
							usageName.element(target.element),
						] as const)
					: target.kind === "route"
						? ([
								"component",
								usageName.route(target.route),
							] as const)
						: (["component", "unknown"] as const);
	const userId = i.member?.user.id ?? i.user?.id ?? "";
	runtime.usage.invocation(kind, name, guildId);
	const channelId = i.channel?.id;
	// the old dispatcher's line (index.ts logCommand): ids and the route, never content
	log.info(
		`[cmd] guild=${guildId || "DM"} channel=${channelId ?? "-"} user=${userId || "-"} route=${JSON.stringify(target.kind === "slash" ? "/" + target.path.join(" ") : "@" + i.type)}`,
	);
	responder.startAutoDefer();
	const send = (r: Response, style: ErrorStyle = "router") =>
		sendResponse(responder, r, style, surface, i);
	let result: UsageResult;
	try {
		if (guildId === undefined || channelId === undefined) {
			// the old commands' answer too; user-installed commands will change this
			await responder.sendRaw(ephemeral("× DMs not supported."));
			result = "ok";
		} else {
			const ctx = makeCtx(runtime, {
				surface,
				guildId,
				channelId,
				userId,
				roles: i.member?.roles ?? [],
			});
			result = await run(registry, runtime, i, target, ctx, send);
		}
	} catch (e) {
		const code = newErrorCode();
		runtime.reportError(guildId ?? "0", sourceOf(target), e, {
			channel_id: channelId,
			user_id: userId,
			route: name,
			error_code: code,
		});
		await responder.sendRaw(ephemeral(INTERACTION_INTERNAL_ERROR));
		result = "error";
	}
	runtime.usage.result(kind, name, result, guildId);
	await responder.finish();
}

function sourceOf(target: Target): string {
	if (target.kind === "slash") return "cmd:" + target.command.name;
	if (target.kind === "element") return "el:" + target.element.kind;
	if (target.kind === "route") return "route:" + target.route.prefix;
	return "el:unknown";
}

async function run(
	registry: Registry,
	runtime: Runtime,
	i: d.APIInteraction,
	target: Target,
	ctx: Ctx,
	send: (r: Response, style?: ErrorStyle) => Promise<void>,
): Promise<UsageResult> {
	const opts = { ownerIds: runtime.ownerIds };
	if (target.kind === "stale") {
		await send(inactive());
		return "ok";
	}
	if (target.kind === "element") {
		const press = parseCustomId(target.customId)!;
		const { responses, denied } = await pressElement(
			target.element,
			press,
			inputsOf(i),
			ctx,
			opts,
		);
		for (const r of responses) await send(r);
		return denied ? "denied" : "ok";
	}
	if (target.kind === "route") {
		const route = target.route;
		const args: unknown = route.parse([...target.parts, ...inputsOf(i)]);
		if (args === undefined) {
			await send(inactive());
			return "ok";
		}
		const denied = await checkRequires(route.requires ?? {}, ctx, opts);
		if (denied) {
			await send({ kind: "error", error: new UserError(denied) });
			return "denied";
		}
		await send(await answer(() => route.handle(ctx, args)));
		return "ok";
	}

	const cmd = target.command;
	const style = cmd.errorStyle;
	if (i.type !== d.InteractionType.ApplicationCommand) return "ok";
	const botPerms = runtime.guilds.botPermissionsFor(ctx.channelId);
	if (
		botPerms !== undefined &&
		(botPerms & d.PermissionFlagsBits.ViewChannel) === 0n
	) {
		await send(
			{
				kind: "reply",
				message: message(
					raw(
						"Commands cannot be used in this channel because I don't have permission to see it.",
					),
				),
				visibility: "private",
			},
			style,
		);
		return "denied";
	}
	const { bot, ...beforeArgs } = cmd.requires;
	const deny = async (text: Text) => {
		await send({ kind: "error", error: new UserError(text) }, style);
		return "denied" as const;
	};
	const early = await checkRequires(
		{ ...beforeArgs, bot: bot && "in" in bot ? undefined : bot },
		ctx,
		opts,
	);
	if (early) return await deny(early);

	const resolved = (i.data as d.APIChatInputApplicationCommandInteractionData)
		.resolved;
	const scope = { guildId: ctx.guild?.id, guilds: runtime.guilds };
	const args: { [name: string]: unknown } = {};
	for (const [name, a] of Object.entries(cmd.args)) {
		const value = target.options.find((o) => o.name === name);
		const parsed = a.fromSlash(
			value && "value" in value ? value : undefined,
			resolved,
			scope,
		);
		if (parsed instanceof ArgError) {
			const text =
				style === "fancy"
					? `error in argument [${parsed.message}]: ${parsed.message}`
					: usageErrorText(cmd, parsed, runtime.docs, {
							slash: true,
							prefix: await prefixOf(ctx),
						});
			await send(
				{ kind: "error", error: new UserError(raw(text)) },
				style,
			);
			return "usage";
		}
		args[name] = parsed;
	}
	if (bot && "in" in bot) {
		const late = await checkRequires({ bot }, ctx, { ...opts, args });
		if (late) return await deny(late);
	}
	await send(await answer(() => cmd.run(ctx, args)), style);
	return "ok";
}

async function prefixOf(ctx: Ctx): Promise<string> {
	return ctx.guild ? await ctx.guild.settings.getPrefix() : "";
}

/** The handler's Response; a thrown UserError is an error response. */
export async function answer(
	fn: () => Response | Promise<Response>,
): Promise<Response> {
	try {
		return await fn();
	} catch (e) {
		if (e instanceof UserError) return { kind: "error", error: e };
		throw e;
	}
}

function ephemeral(content: string): d.APIInteractionResponse {
	return {
		type: d.InteractionResponseType.ChannelMessageWithSource,
		data: {
			content,
			flags: d.MessageFlags.Ephemeral,
			allowed_mentions: { parse: [] },
		},
	};
}

async function sendResponse(
	responder: Responder,
	r: Response,
	style: ErrorStyle,
	surface: Surface,
	i: d.APIInteraction,
): Promise<void> {
	const T = d.InteractionResponseType;
	const flags = (visibility: "public" | "private") =>
		visibility === "private" ? d.MessageFlags.Ephemeral : undefined;
	const onMessage =
		surface === "component" ||
		(surface === "modal" && "message" in i && i.message !== undefined);
	switch (r.kind) {
		case "reply":
			return await responder.sendRaw({
				type: T.ChannelMessageWithSource,
				data: { ...wireMessage(r.message), flags: flags(r.visibility) },
			});
		case "update":
			if (!onMessage) throw new Error("update: not from a message");
			return await responder.sendRaw({
				type: T.UpdateMessage,
				data: wireMessage(r.message),
			});
		case "modal":
			if (surface === "modal")
				throw new Error("a modal can't open a modal");
			return await responder.sendRaw({
				type: T.Modal,
				data: wireModal(r.modal),
			});
		case "defer":
			await responder.sendRaw({
				type: T.DeferredChannelMessageWithSource,
				data: { flags: flags(r.visibility) },
			});
			return await sendResponse(
				responder,
				await answer(r.later),
				style,
				surface,
				i,
			);
		case "none":
			if (!onMessage) throw new Error("none: only for buttons");
			return await responder.sendRaw({ type: T.DeferredMessageUpdate });
		case "error":
			return await responder.sendRaw({
				type: T.ChannelMessageWithSource,
				data: {
					...wireMessage(
						message(interactionErrorText(style, r.error.text)),
					),
					flags: d.MessageFlags.Ephemeral,
				},
			});
	}
}

const AUTOCOMPLETE_MAX = 25;

async function autocomplete(
	cmd: Command,
	options: Option[],
	responder: Responder,
): Promise<void> {
	const focused = options.find((o) => "focused" in o && o.focused);
	const a = focused && ownGet(cmd.args, focused.name);
	if (
		!a?.autocomplete ||
		focused?.type !== d.ApplicationCommandOptionType.String
	)
		return; // no answer: Discord shows nothing
	const choices = a
		.autocomplete(focused.value)
		.filter((c, i) => !!c.trim() && i < AUTOCOMPLETE_MAX)
		.map((c) => ({ name: c, value: c }));
	await responder.sendRaw({
		type: d.InteractionResponseType.ApplicationCommandAutocompleteResult,
		data: { choices },
	});
}
