// Interactions for framework handlers: slash commands and their autocomplete, and presses
// of element and route components and modals. Finds the handler, checks `requires`, reads
// the arguments, runs it, sends its Response, counts it, and reports what it didn't expect.
//
// interactions/ has the parts: target.ts finds the handler, presser.ts who and where,
// names.ts what it is counted as, run.ts runs it, autocomplete.ts answers a typed option,
// send.ts sends the Response.

import * as d from "discord-api-types/v10";
import { createCtx, type Runtime, type Surface } from "./context";
import {
	interactionErrorText,
	createErrorCode,
	thrownErrorText,
} from "./errors";
import { readInput } from "./input";
import { answerKept, keepForm, reopenForm, splitForm } from "./elements/forms";
import { stripPosition } from "./message";
import { fetchedButtons } from "./discord-facade";
import type { Response } from "./response";
import type { UsageResult } from "../../observability/command-usage";
import { logger } from "../../observability/log";
import { logCommand } from "./command-log";
import type { Catalog } from "./i18n";
import { answerAutocomplete } from "./interactions/autocomplete";
import { namesOf } from "./interactions/names";
import {
	handlerGuildId,
	runsOutsideServers,
	presserOf,
	type Presser,
} from "./interactions/presser";
import { run } from "./interactions/run";
import { ephemeral, sendResponse, type Responder } from "./interactions/send";
import type { Target } from "./interactions/target";
import { textOf } from "./i18n";

const log = logger("interactions");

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
	// the presser's locale, as the ctx's (context.ts createCtx)
	const t = runtime.catalog(
		("locale" in i ? i.locale : undefined) ?? i.guild_locale,
	);
	const now = Date.now();
	// a form, as it's opened: kept, for "Keep editing" (elements/forms.ts)
	const keep = (modal: d.APIModalInteractionResponseCallbackData) =>
		keepForm(runtime.elements, userId, now, modal);
	// a kept form's submit: its first answer keeps what was typed when it's a refusal
	let form =
		i.type === d.InteractionType.ModalSubmit
			? splitForm(stripPosition(i.data.custom_id)).form
			: undefined;
	const send = async (r: Response) => {
		if (form !== undefined) {
			const kept = form;
			form = undefined;
			r = await answerKept(
				runtime.elements,
				t,
				kept,
				userId,
				readInput(i)?.input.fields,
				r,
				now,
			);
		}
		await sendResponse(responder, r, surface, i, keep);
	};
	let result: UsageResult;
	try {
		if (
			channelId === undefined ||
			(guildId === undefined && !runsOutsideServers(target))
		) {
			// a command that opts into DMs (or user installs) runs there
			await responder.sendRaw(
				ephemeral(
					interactionErrorText(
						t.framework.requires.serverOnly(
							textOf(t.framework.requires.doThat),
						),
					),
				),
			);
			result = "ok";
		} else if (target.kind === "form") {
			const reopened = await reopenForm(
				runtime.elements,
				target.customId,
				userId,
			);
			if (reopened)
				await responder.sendRaw({
					type: d.InteractionResponseType.Modal,
					data: reopened,
				});
			else
				await responder.sendRaw(
					ephemeral(textOf(t.framework.stale.oldForm)),
				);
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
				messageButtons:
					"message" in i && i.message
						? fetchedButtons(i.message.components ?? [])
						: undefined,
				locale: "locale" in i ? i.locale : undefined,
				guildLocale: i.guild_locale,
				interaction: { app: i.application_id, token: i.token },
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
		await answerInternalError(runtime, responder, names, who, e, t);
		result = "error";
	}
	runtime.usage.result(kind, name, result, guildId);
	await responder.finish();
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
	t: Catalog,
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
		.sendRaw(ephemeral(interactionErrorText(thrownErrorText(t, e, code))))
		.catch((e2: unknown) => log.warn("error reply failed", { err: e2 }));
}
