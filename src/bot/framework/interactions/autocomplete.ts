// Suggestions while a slash command's option is typed.

import * as d from "discord-api-types/v10";
import type { Command } from "../command";
import { createCtx, type Ctx, type Runtime } from "../context";
import { MAX_AUTOCOMPLETE_CHOICES, MAX_CHOICE_TEXT } from "../limits";
import { checkRequires } from "../requires";
import { usageName } from "../usage";
import { ownGet } from "../../../lib/safekeys";
import { plainOf } from "../i18n";
import { plainField } from "../wire-text";
import { namesOf } from "./names";
import { handlerGuildId, type Presser } from "./presser";
import type { Responder } from "./send";
import type { Option, Target } from "./target";

/** A slash command's option being typed: its suggestions (none if it throws, reported). */
export async function answerAutocomplete(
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
		locale: "locale" in i ? i.locale : undefined,
		guildLocale: i.guild_locale,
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
						!!plainOf(c.name).trim() &&
						(typeof c.value !== "string" ||
							c.value.length <= MAX_CHOICE_TEXT),
				)
				.map((c) => ({
					...c,
					...plainField("name", c.name, MAX_CHOICE_TEXT),
				}))
				.slice(0, MAX_AUTOCOMPLETE_CHOICES);
	await responder.sendRaw({
		type: d.InteractionResponseType.ApplicationCommandAutocompleteResult,
		data: { choices },
	});
}
