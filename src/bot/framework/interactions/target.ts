// Which framework handler an interaction is for: a slash command, a context menu command,
// an element or a route (by its custom_id), an old menu's button; stale or unknown otherwise.

import type { MessageId, UserId } from "../../../lib/snowflake";
import * as d from "discord-api-types/v10";
import { FORM_PREFIX, splitForm } from "../elements/forms";
import type { Command } from "../command";
import type { AnyElement } from "../elements";
import { parseCustomId } from "../elements/custom-id";
import { FRESH_PREFIX } from "../elements/press";
import type { FeatureRegistry } from "../feature";
import type { MovedSlash, MovedTo } from "../notices";
import {
	MESSAGE_ACTION_PREFIX,
	type MessageCommand,
	type TargetUser,
	type UserCommand,
} from "../menu";
import { stripPosition } from "../message";
import { isElementRoute, type Route } from "../routes";

export type Option = d.APIApplicationCommandInteractionDataOption;

export type Target =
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
	/** a message command (menu.ts), on the message `messageId` */
	| { kind: "message"; command: MessageCommand; messageId: MessageId }
	/** a user command (menu.ts), on the member `user` */
	| { kind: "user"; command: UserCommand; user: TargetUser }
	/** a button of an old menu (menu.ts) */
	| {
			kind: "action";
			parts: string[];
			commands: ReadonlyMap<string, MessageCommand>;
	  }
	/**
	 * an element custom_id of a kind that no longer exists, or an element route's that
	 * doesn't parse (`usage`: its prefix)
	 */
	| { kind: "stale"; usage?: string }
	/** an element custom_id of a kind a redesign replaced (Feature.retiredElements) */
	| { kind: "retired"; elementKind: string; now: MovedTo }
	/** "Keep editing" under a refused form's answer (elements/forms.ts) */
	| { kind: "form"; customId: string }
	/** "Open a new one" under a stale press's answer: the element's first page (elements/press.ts) */
	| { kind: "fresh"; element: AnyElement }
	/**
	 * nothing the bot has: a button, form or command that's gone (or never was);
	 * `prefix`: a component's custom_id prefix, for the log; `moved`: a slash command a
	 * rename replaced (Feature.movedSlash), its words and where it is now
	 */
	| {
			kind: "unknown";
			prefix?: string;
			moved?: MovedSlash;
	  };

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
		const words = path.join(" ");
		const command = registry.slash.get(words);
		if (command) return { kind: "slash", command, path, options };
		const moved = registry.movedSlash.get(words);
		return moved ? { kind: "unknown", moved } : { kind: "unknown" };
	}
	if (
		i.type === d.InteractionType.ApplicationCommand &&
		i.data.type === d.ApplicationCommandType.Message
	) {
		const command = registry.messageCommands.get(i.data.name);
		return command
			? {
					kind: "message",
					command,
					// the right-clicked message: its id enters here
					messageId: i.data.target_id as MessageId,
				}
			: { kind: "unknown" };
	}
	if (
		i.type === d.InteractionType.ApplicationCommand &&
		i.data.type === d.ApplicationCommandType.User
	) {
		const command = registry.userCommands.get(i.data.name);
		const id = i.data.target_id as UserId;
		return command
			? {
					kind: "user",
					command,
					// the right-clicked member, as Discord resolved them
					user: { id, bot: i.data.resolved.users[id]?.bot === true },
				}
			: { kind: "unknown" };
	}
	if (
		i.type !== d.InteractionType.MessageComponent &&
		i.type !== d.InteractionType.ModalSubmit
	)
		return { kind: "unknown" };
	// a kept form's submit: its row is the framework's, the rest is its handler's
	const customId =
		i.type === d.InteractionType.ModalSubmit
			? splitForm(stripPosition(i.data.custom_id)).customId
			: stripPosition(i.data.custom_id);
	if (customId.startsWith(FORM_PREFIX + "|"))
		return { kind: "form", customId };
	return componentTarget(registry, customId);
}

/** The handler of a component's or form's custom_id, its position taken off. */
function componentTarget(registry: FeatureRegistry, customId: string): Target {
	const press = parseCustomId(customId);
	if (press) {
		const element = registry.elements.get(press.kind);
		if (element) return { kind: "element", element, press };
		const now = registry.retiredElements.get(press.kind);
		return now
			? { kind: "retired", elementKind: press.kind, now }
			: { kind: "stale" };
	}
	// split always returns at least one part, so the default is never used
	const [prefix = "", ...parts] = customId.split("|");
	if (prefix === MESSAGE_ACTION_PREFIX)
		return { kind: "action", parts, commands: registry.oldMenuButtons };
	if (prefix === FRESH_PREFIX) {
		const element = registry.elements.get(parts[0] ?? "");
		return element?.home ? { kind: "fresh", element } : { kind: "stale" };
	}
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
