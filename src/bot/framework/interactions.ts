// Interactions for framework handlers: slash commands and their autocomplete, and presses
// of element and route components and modals. Finds the handler, checks `requires`, reads
// the arguments, runs it, sends its Response, counts it, and reports what it didn't expect.

import type { MessageId } from "../../lib/snowflake";
import * as d from "discord-api-types/v10";
import { ArgError } from "./args";
import { runCommand, runsOutsideBotGuilds, type Command } from "./command";
import { createCtx, type Ctx, type Runtime, type Surface } from "./context";
import { usageErrorText } from "./docs";
import {
	parseCustomId,
	pressElement,
	inactive,
	type AnyElement,
} from "./elements";
import {
	MARKERS,
	interactionErrorText,
	createErrorCode,
	thrownErrorText,
} from "./errors";
import type { FeatureRegistry } from "./feature";
import {
	MESSAGE_ACTION_PREFIX,
	MESSAGE_MENU_NAME,
	runMessageAction,
	showMessageMenu,
	type MessageAction,
} from "./menu";
import { slashMention } from "./markup";
import {
	Text,
	markup,
	message,
	raw,
	stripPosition,
	wireMessage,
	type WireFile,
} from "./message";
import {
	isLayout,
	prefixView,
	wireView,
	wireViewFiles,
	type View,
} from "./view";
import { readInput } from "./input";
import { wireModal } from "./modal";
import { checkRequires } from "./requires";
import { fail, handlerResponse, reply, type Response } from "./response";
import { isElementRoute, type Route } from "./routes";
import { usageName } from "./usage";
import type { UsageResult } from "../../observability/command-usage";
import { logger, logCommand } from "../../observability/log";
import { loadCommandPrefix } from "./naming";
import { ownGet } from "../../lib/safekeys";
import { truncate } from "../../lib/text";
import { splitAtNewlines } from "./text";
import { shownName } from "../../lib/shown-name";

const log = logger("interactions");

/**
 * Answers one interaction (src/bot/interactions/responder.ts): the first sendRaw is
 * the initial response, later ones become followups or edits of it, and it defers by
 * itself if nothing answered within ~2 s.
 */
export interface Responder {
	/** `files`: uploads, sent as multipart with the response */
	sendRaw(value: d.APIInteractionResponse, files?: WireFile[]): Promise<void>;
	startAutoDefer(): void;
	finish(): Promise<void>;
}

type Option = d.APIApplicationCommandInteractionDataOption;
type Actions = ReadonlyMap<string, MessageAction>;

type Target =
	| { kind: "slash"; command: Command; path: string[]; options: Option[] }
	| {
			kind: "element";
			element: AnyElement;
			press: { id: number; stage: number; parts: string[] };
			/** the usage name, for a press through an element route (its prefix) */
			usage?: string;
	  }
	// eslint-disable-next-line @typescript-eslint/no-explicit-any -- routes of any argument type
	| { kind: "route"; route: Route<any>; parts: string[] }
	/** the message context menu (menu.ts), on the message `messageId` */
	| { kind: "menu"; messageId: MessageId; actions: Actions }
	/** a button of the menu */
	| { kind: "action"; parts: string[]; actions: Actions }
	/**
	 * an element custom_id of a kind that no longer exists, or an element route's that
	 * doesn't parse (`usage`: its prefix)
	 */
	| { kind: "stale"; usage?: string }
	/**
	 * nothing the bot has: a button, form or command that's gone (or never was);
	 * `prefix`: a component's custom_id prefix, for the log
	 */
	| { kind: "unknown"; prefix?: string };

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
			first === undefined ||
			options.length !== 1 ||
			(first.type !== d.ApplicationCommandOptionType.Subcommand &&
				first.type !== d.ApplicationCommandOptionType.SubcommandGroup)
		)
			return { path, options };
		path.push(first.name);
		options = first.options ?? [];
	}
}

/** The framework handler for this interaction ("unknown" if it has none). */
export function findTarget(
	registry: FeatureRegistry,
	i: d.APIInteraction,
): Target {
	if (
		(i.type === d.InteractionType.ApplicationCommand ||
			i.type === d.InteractionType.ApplicationCommandAutocomplete) &&
		i.data.type === d.ApplicationCommandType.ChatInput
	) {
		const { path, options } = slashLeaf(
			i.data as d.APIChatInputApplicationCommandInteractionData,
		);
		const command = registry.slash.get(path.join(" "));
		return command
			? { kind: "slash", command, path, options }
			: { kind: "unknown" };
	}
	if (
		i.type === d.InteractionType.ApplicationCommand &&
		i.data.type === d.ApplicationCommandType.Message
	)
		return i.data.name === MESSAGE_MENU_NAME && registry.messageActions.size
			? {
					kind: "menu",
					// the right-clicked message: its id enters here
					messageId: i.data.target_id as MessageId,
					actions: registry.messageActions,
				}
			: { kind: "unknown" };
	if (
		i.type !== d.InteractionType.MessageComponent &&
		i.type !== d.InteractionType.ModalSubmit
	)
		return { kind: "unknown" };
	const customId = stripPosition(i.data.custom_id);
	const press = parseCustomId(customId);
	if (press) {
		const element = registry.elements.get(press.kind);
		return element
			? { kind: "element", element, press }
			: { kind: "stale" };
	}
	// split always returns at least one part, so the default is never used
	const [prefix = "", ...parts] = customId.split("|");
	if (prefix === MESSAGE_ACTION_PREFIX && registry.messageActions.size)
		return { kind: "action", parts, actions: registry.messageActions };
	const route = registry.routes.get(prefix);
	if (!route) return { kind: "unknown", prefix };
	if (!isElementRoute(route)) return { kind: "route", route, parts };
	const old = route.parse(parts);
	if (!old) return { kind: "stale", usage: prefix };
	const element = registry.elements.get(old.kind);
	if (!element) return { kind: "stale", usage: prefix };
	// an unreadable stage matches no row's: the press redraws
	const at = { ...old, stage: old.stage ?? -1 };
	return { kind: "element", element, press: at, usage: prefix };
}

export async function handleInteraction(
	runtime: Runtime,
	i: d.APIInteraction,
	target: Target,
	responder: Responder,
): Promise<void> {
	const who = presserOf(i);
	const { guildId, userId, channelId } = who;
	if (i.type === d.InteractionType.ApplicationCommandAutocomplete) {
		// only slash commands get suggestions
		if (target.kind === "slash")
			await answerAutocomplete(runtime, i, target, responder, who);
		return;
	}
	const surface: Surface =
		i.type === d.InteractionType.ApplicationCommand
			? "slash"
			: i.type === d.InteractionType.ModalSubmit
				? "modal"
				: "component";
	const names = namesOf(target, surface, i);
	const [kind, name] = names.usage;
	runtime.usage.invocation(kind, name, guildId);
	logInteraction(i, target, who);
	responder.startAutoDefer();
	const send = (r: Response) => sendResponse(responder, r, surface, i);
	let result: UsageResult;
	try {
		if (
			channelId === undefined ||
			(guildId === undefined && !offeredOutsideBotGuilds(target))
		) {
			// a command that opts into DMs (or user installs) runs there
			await responder.sendRaw(ephemeral(SERVER_ONLY));
			result = "ok";
		} else {
			const read = readInput(i);
			const ctx = createCtx(runtime, {
				surface,
				guildId: handlerGuildId(i, target),
				channelId,
				userId,
				userName: who.userName,
				displayName: who.displayName,
				roles: i.member?.roles ?? [],
				input: read?.input,
				messageId:
					"message" in i && i.message ? i.message.id : undefined,
			});
			result = await run(
				runtime,
				i,
				target,
				ctx,
				send,
				read?.parts ?? [],
			);
		}
	} catch (e) {
		await answerInternalError(runtime, responder, names, who, e);
		result = "error";
	}
	runtime.usage.result(kind, name, result, guildId);
	await responder.finish();
}

/** Who pressed or typed, and where. */
type Presser = {
	guildId: string | undefined;
	userId: string;
	userName: string | undefined;
	/** the name the server shows: nickname, else display name, else username */
	displayName: string | undefined;
	channelId: string | undefined;
};

function presserOf(i: d.APIInteraction): Presser {
	const userId = i.member?.user.id ?? i.user?.id;
	// Discord sends `member` in a guild and `user` elsewhere: without either it isn't an
	// interaction to answer as someone
	if (userId === undefined) throw new Error("an interaction without a user");
	return {
		guildId: i.guild_id,
		userId,
		userName: i.member?.user.username ?? i.user?.username,
		displayName: i.member
			? shownName({
					nick: i.member.nick,
					globalName: i.member.user.global_name,
					username: i.member.user.username,
				})
			: undefined,
		channelId: interactionChannelId(i),
	};
}

/** A slash command's option being typed: its suggestions (none if it throws, reported). */
async function answerAutocomplete(
	runtime: Runtime,
	i: d.APIInteraction,
	target: Extract<Target, { kind: "slash" }>,
	responder: Responder,
	{ guildId, userId, userName, channelId }: Presser,
): Promise<void> {
	const ctx = createCtx(runtime, {
		surface: "slash",
		guildId: handlerGuildId(i, target),
		channelId: channelId ?? "",
		userId,
		userName,
		roles: i.member?.roles ?? [],
	});
	try {
		await autocomplete(
			target.command,
			target.options,
			ctx,
			runtime.ownerIds,
			responder,
		);
	} catch (e) {
		// no answer: Discord shows no suggestions
		runtime.reportError(guildId, namesOf(target, "slash", i).source, e, {
			channel_id: channelId,
			user_id: userId,
			route: "autocomplete " + usageName.slash(target.path),
		});
	}
}

/** The command log's line: the slash command, or the interaction's type. */
function logInteraction(
	i: d.APIInteraction,
	target: Target,
	{ guildId, userId, channelId }: Presser,
): void {
	logCommand({
		guild: guildId,
		channel: channelId,
		user: userId || undefined,
		command:
			target.kind === "slash"
				? "/" + target.path.join(" ")
				: target.kind === "unknown" &&
					  i.type === d.InteractionType.ApplicationCommand
					? "/" + i.data.name
					: "@" + i.type,
	});
}

/** A handler threw: reported with a code, and the presser told the code. */
async function answerInternalError(
	runtime: Runtime,
	responder: Responder,
	names: ReturnType<typeof namesOf>,
	{ guildId, userId, channelId }: Presser,
	e: unknown,
): Promise<void> {
	const code = createErrorCode();
	runtime.reportError(guildId, names.source, e, {
		channel_id: channelId,
		user_id: userId,
		route: names.usage[1],
		error_code: code,
	});
	// the error is reported; the reply failing too mustn't skip the count and finish()
	await responder
		.sendRaw(
			ephemeral(
				interactionErrorText(raw(thrownErrorText(e, code))).markdown,
			),
		)
		.catch((e2: unknown) => log.warn("error reply failed", { err: e2 }));
}

/**
 * A slash command whose `install` offers it in DMs or by user install (it has no guild
 * requirements): it runs without a guild there.
 */
function offeredOutsideBotGuilds(target: Target): boolean {
	const install =
		target.kind === "slash" ? target.command.install : undefined;
	return install !== undefined && runsOutsideBotGuilds(install);
}

/**
 * The guild the handler runs in: the interaction's, unless a user-installed command runs
 * in a server the bot isn't installed in (Discord leaves the guild install out of
 * authorizing_integration_owners there). The framework has no state or settings for such
 * a server, so the command runs as in a DM. Other targets keep the interaction's guild.
 */
function handlerGuildId(
	i: d.APIInteraction,
	target: Target,
): string | undefined {
	if (i.guild_id === undefined || !offeredOutsideBotGuilds(target))
		return i.guild_id;
	const owners = i.authorizing_integration_owners as
		d.APIAuthorizingIntegrationOwnersMap | undefined;
	return owners?.[d.ApplicationIntegrationType.GuildInstall] === i.guild_id
		? i.guild_id
		: undefined;
}

/**
 * What a press of `target` is called: the usage counters' kind and name, and the source
 * error reports name. A modal submit counts as the modal, whatever opened it.
 */
function namesOf(
	target: Target,
	surface: Surface,
	i: d.APIInteraction,
): {
	usage: ["slash" | "component" | "context_menu", string];
	source: string;
} {
	const component = (
		name: string,
	): ["slash" | "component" | "context_menu", string] => [
		"component",
		surface === "modal" ? usageName.modal : name,
	];
	switch (target.kind) {
		case "slash":
			return {
				usage: ["slash", usageName.slash(target.path)],
				source: "cmd:" + target.command.name,
			};
		case "menu":
			return {
				usage: ["context_menu", MESSAGE_MENU_NAME],
				source: "menu:" + MESSAGE_MENU_NAME,
			};
		case "unknown":
			// a command that's gone: counted under "unknown" names, never its own
			return {
				usage:
					i.type !== d.InteractionType.ApplicationCommand
						? component("unknown")
						: i.data.type === d.ApplicationCommandType.ChatInput
							? ["slash", "/unknown"]
							: ["context_menu", "unknown"],
				source: "unknown",
			};
		case "action":
			return {
				usage: component(MESSAGE_ACTION_PREFIX),
				source: "route:" + MESSAGE_ACTION_PREFIX,
			};
		case "element":
			return {
				usage: component(
					target.usage ?? usageName.element(target.element),
				),
				source: "el:" + target.element.kind,
			};
		case "route":
			return {
				usage: component(usageName.route(target.route)),
				source: "route:" + target.route.prefix,
			};
		case "stale":
			return {
				usage: component(target.usage || "unknown"),
				source: "el:unknown",
			};
	}
}

async function run(
	runtime: Runtime,
	i: d.APIInteraction,
	target: Target,
	ctx: Ctx,
	send: (r: Response) => Promise<void>,
	/** a select's values or a modal's text inputs, appended to the custom_id's parts */
	inputs: string[],
): Promise<UsageResult> {
	const r: Run = { runtime, i, ctx, send, inputs };
	if (target.kind === "stale") {
		runtime.usage.event("element_stale", "refused", i.guild_id);
		await send(inactive());
		return "ok";
	}
	if (target.kind === "unknown") {
		if (i.type === d.InteractionType.ModalSubmit) {
			await send(fail(EXPIRED_FORM));
			return "ok";
		}
		if (i.type !== d.InteractionType.ApplicationCommand) {
			if (i.type === d.InteractionType.MessageComponent)
				log.info("unknown button", {
					kind: target.prefix,
				});
			await send(fail(GONE_BUTTON));
			return "ok";
		}
		// a command: answered after the visibility check below
	}
	if (target.kind === "element") return await runElement(r, target);
	if (target.kind === "route") return await runRoute(r, target);
	if (target.kind === "action") {
		await send(
			await handlerResponse(() =>
				runMessageAction(target.actions, ctx, target.parts),
			),
		);
		return "ok";
	}
	if (i.type !== d.InteractionType.ApplicationCommand) return "ok";
	if (await cantSeeChannel(r)) return "ok"; // answered: not a failure of the command
	if (target.kind === "unknown") {
		// a command that was removed: Discord can show it for a while after
		await send(
			fail(
				markup`This command no longer exists. To see the commands, use ${slashMention("help")}.`,
			),
		);
		return "ok";
	}
	if (target.kind === "menu") {
		await send(
			await handlerResponse(() =>
				showMessageMenu(
					target.actions.values(),
					ctx,
					ctx.channelId,
					target.messageId,
				),
			),
		);
		return "ok";
	}
	return await runSlashCommand(r, target);
}

/** An interaction being answered: from where, by whom, and how to answer it. */
type Run = {
	runtime: Runtime;
	i: d.APIInteraction;
	ctx: Ctx;
	send: (r: Response) => Promise<void>;
	/** a select's values or a modal's text inputs */
	inputs: string[];
};

/** A press on a persistent element (elements.ts pressElement). */
async function runElement(
	{ runtime, i, ctx, send, inputs }: Run,
	target: Extract<Target, { kind: "element" }>,
): Promise<UsageResult> {
	const pressed = "message" in i ? i.message : undefined;
	const { responses, denied, stale, error } = await pressElement(
		target.element,
		target.press,
		inputs,
		{
			...ctx,
			element: { id: target.press.id, stage: target.press.stage },
		},
		{
			ownerIds: runtime.ownerIds,
			message: pressed && {
				layout:
					((pressed.flags ?? 0) & d.MessageFlags.IsComponentsV2) !==
					0,
			},
		},
	);
	if (stale) runtime.usage.event("element_stale", stale, i.guild_id);
	// a stored state the element can't render: the presser was told it's no longer
	// active, and the error goes to the reports
	if (error !== undefined) {
		const names = namesOf(target, ctx.surface, i);
		runtime.reportError(i.guild_id, names.source, error, {
			channel_id: ctx.channelId,
			user_id: ctx.user.id,
			route: names.usage[1],
		});
	}
	for (const r of responses) await send(r);
	return denied ? "denied" : "ok";
}

/** A press on a route's button, or its modal's submit (routes.ts). */
async function runRoute(
	{ runtime, ctx, send, inputs }: Run,
	target: Extract<Target, { kind: "route" }>,
): Promise<UsageResult> {
	const route = target.route;
	const args: unknown = route.parse([...target.parts, ...inputs]);
	if (args === undefined) {
		await send(inactive());
		return "ok";
	}
	const denied = await checkRequires(route.requires ?? {}, ctx, {
		ownerIds: runtime.ownerIds,
	});
	if (denied) {
		await send(fail(denied));
		return "denied";
	}
	await send(await handlerResponse(() => route.handle(ctx, args)));
	return "ok";
}

/** Whether the bot can't see the channel, so a command can't answer there: then says so. */
async function cantSeeChannel({ runtime, ctx, send }: Run): Promise<boolean> {
	const botPerms = runtime.guilds.botPermissionsFor(ctx.channelId);
	if (
		botPerms === undefined ||
		(botPerms & d.PermissionFlagsBits.ViewChannel) !== 0n
	)
		return false;
	await send({
		kind: "reply",
		message: message(
			raw(
				"I can't see this channel, so I can't answer here. Give my role the **View Channel** permission in this channel's permissions, then try again.",
			),
		),
		visibility: "private",
	});
	return true;
}

/** A slash command: its options read as its arguments, then run (command.ts runCommand). */
async function runSlashCommand(
	{ runtime, i, ctx, send }: Run,
	target: Extract<Target, { kind: "slash" }>,
): Promise<UsageResult> {
	const cmd = target.command;
	const resolved = (i.data as d.APIChatInputApplicationCommandInteractionData)
		.resolved;
	const outcome = await runCommand(cmd, ctx, runtime.ownerIds, () => {
		const scope = { guildId: ctx.guild?.id, guilds: runtime.guilds };
		const args: { [name: string]: unknown } = {};
		for (const [name, a] of Object.entries(cmd.args)) {
			const value = target.options.find((o) => o.name === name);
			const parsed: unknown = a.fromSlash(
				value && "value" in value ? value : undefined,
				resolved,
				scope,
			);
			if (parsed instanceof ArgError) return { error: parsed };
			args[name] = parsed;
		}
		return { args };
	});
	switch (outcome.kind) {
		case "denied":
			await send(fail(outcome.text));
			return "denied";
		case "usage": {
			const error = outcome.error!; // every option is read: none left over
			const text = usageErrorText(cmd, error, runtime.docs, {
				slash: true,
				prefix: await loadCommandPrefix(ctx),
			});
			await send(fail(raw(text)));
			return "usage";
		}
		case "response":
			await send(outcome.response);
			return "ok";
	}
}

/** A press of a button the bot no longer has. */
const GONE_BUTTON =
	"I don't have this button anymore, so it does nothing. Use the command again to get new buttons.";
/** A form no handler takes. */
const EXPIRED_FORM =
	"This form is out of date. Open it again from its button or command.";

/** The answer to a command or press in DMs that only works in a server. */
const SERVER_ONLY =
	"This only works in a server. Use it in a server channel where I am.";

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

/**
 * A view's JSON with `extraFlags` (ephemeral) added to its own; `edit`: it replaces a
 * message (a layout then clears a legacy message's content and embeds).
 */
function messageData(v: View, extraFlags?: number, edit = false) {
	if (v.replyTo)
		throw new Error(
			"replyTo: an interaction answer can't reply to a message",
		);
	const json = wireView(v, { edit });
	const flags = (json.flags ?? 0) | (extraFlags ?? 0);
	// an edit's layout has content: null (WireLayoutEdit), which Discord takes but
	// discord-api-types' callback data doesn't allow
	return {
		...json,
		flags: flags || undefined,
	} as d.APIInteractionResponseCallbackData;
}

function filesOf(v: View): WireFile[] | undefined {
	const files = wireViewFiles(v);
	return files.length ? files : undefined;
}

/**
 * Whether updating the interaction's message with `v` turns a legacy message into a
 * layout (the update then clears its content and embeds, as Discord requires). A layout
 * can never become a legacy message again, so an update that tries throws before
 * anything is sent.
 */
function upgradesMessage(i: d.APIInteraction, v: View): boolean {
	const flags = "message" in i && i.message ? (i.message.flags ?? 0) : 0;
	const v2 = (flags & d.MessageFlags.IsComponentsV2) !== 0;
	if (v2 && !isLayout(v))
		throw new Error(
			"update: a components v2 message can't become a legacy message (Discord refuses it); render a layout",
		);
	return !v2 && isLayout(v);
}

/**
 * A reply, as one message or (longer than a message takes) split at newlines like a text
 * reply: the first part with everything else (embeds, buttons, files), the rest as
 * followups.
 */
async function sendReply(
	responder: Responder,
	r: Extract<Response, { kind: "reply" }>,
): Promise<void> {
	if (r.onSent) throw new Error("onSent: only text command replies have it");
	if (r.deleteAfter !== undefined)
		throw new Error("deleteAfter is for text command replies");
	// a tone puts its marker before the text
	const shown = r.tone
		? prefixView(r.message, raw(MARKERS[r.tone][0] + " "))
		: r.message;
	// longer than a message takes: split at newlines like a text reply, the first
	// part with everything else (embeds, buttons, files), the rest as followups
	const text = isLayout(shown) ? undefined : shown.text;
	const parts =
		text && !isLayout(shown)
			? splitAtNewlines(text.markdown).map((part, n): View =>
					n === 0
						? { ...shown, text: new Text(part, text.pings) }
						: {
								text: new Text(part, text.pings),
								silent: shown.silent,
							},
				)
			: [shown];
	for (const part of parts)
		await responder.sendRaw(
			{
				type: d.InteractionResponseType.ChannelMessageWithSource,
				data: messageData(
					part,
					r.visibility === "private"
						? d.MessageFlags.Ephemeral
						: undefined,
				),
			},
			filesOf(part),
		);
}

async function sendResponse(
	responder: Responder,
	r: Response,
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
			return await sendReply(responder, r);
		case "update":
			if (!onMessage) throw new Error("update: not from a message");
			return await responder.sendRaw(
				{
					type: T.UpdateMessage,
					data: messageData(
						r.message,
						undefined,
						upgradesMessage(i, r.message),
					),
				},
				filesOf(r.message),
			);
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
				await handlerResponse(r.later),
				surface,
				i,
			);
		case "warned":
			for (const w of r.warnings)
				await sendResponse(
					responder,
					reply(message(w), { tone: "warning" }),
					surface,
					i,
				);
			return await sendResponse(responder, r.response, surface, i);
		case "none":
			if (!onMessage) throw new Error("none: only for buttons");
			return await responder.sendRaw({ type: T.DeferredMessageUpdate });
		case "answerFirst":
			await sendResponse(responder, r.answer, surface, i);
			return await r.rest();
		case "error":
			return await responder.sendRaw({
				type: T.ChannelMessageWithSource,
				data: {
					...wireMessage(message(interactionErrorText(r.error.text))),
					flags: d.MessageFlags.Ephemeral,
				},
			});
	}
}

const AUTOCOMPLETE_MAX = 25;
const AUTOCOMPLETE_TEXT_MAX = 100;

/**
 * Suggestions while an option is typed; none for someone the command would refuse (they
 * may show what the command reads, e.g. /autodelete remove lists the rules). The bot's own
 * permissions aren't checked: they don't decide who may see anything.
 */
async function autocomplete(
	cmd: Command,
	options: Option[],
	ctx: Ctx,
	ownerIds: readonly string[],
	responder: Responder,
): Promise<void> {
	const focused = options.find((o) => "focused" in o && o.focused);
	const a = focused && ownGet(cmd.args, focused.name);
	if (
		!a?.autocomplete ||
		focused?.type !== d.ApplicationCommandOptionType.String
	)
		return; // no answer: Discord shows nothing
	const { bot: _bot, ...who } = cmd.requires;
	const denied = await checkRequires(who, ctx, { ownerIds });
	const choices = denied
		? []
		: (await a.autocomplete(focused.value, ctx))
				// Discord refuses the whole list if a value is longer than 100 characters, or a
				// name empty or longer (a choice can echo what was typed)
				.filter(
					(c) =>
						!!c.name.trim() &&
						(typeof c.value !== "string" ||
							c.value.length <= AUTOCOMPLETE_TEXT_MAX),
				)
				.map((c) => ({
					...c,
					name: truncate(c.name, AUTOCOMPLETE_TEXT_MAX),
				}))
				.slice(0, AUTOCOMPLETE_MAX);
	await responder.sendRaw({
		type: d.InteractionResponseType.ApplicationCommandAutocompleteResult,
		data: { choices },
	});
}

/** The interaction's channel: `channel.id`, else the older `channel_id` (the same id). */
function interactionChannelId(i: d.APIInteraction): string | undefined {
	// eslint-disable-next-line @typescript-eslint/no-deprecated -- the fallback for a payload without `channel`
	return i.channel?.id ?? i.channel_id;
}
