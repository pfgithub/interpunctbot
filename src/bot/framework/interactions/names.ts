// What a handled interaction is called in the usage counters and in error reports.

import * as d from "discord-api-types/v10";
import { FORM_PREFIX } from "../elements/forms";
import { FRESH_PREFIX } from "../elements/press";
import type { Surface } from "../context";
import { MESSAGE_ACTION_PREFIX } from "../menu";
import { usageName } from "../usage";
import type { Target } from "./target";

/**
 * What a press of `target` is called: the usage counters' kind and name, and the source
 * error reports name. A modal submit counts as the modal, whatever opened it.
 */
export function namesOf(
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
		case "message":
		case "user": {
			// a message and a user command may share a name
			const name = `${target.kind} ${target.command.name}`;
			return { usage: ["context_menu", name], source: "menu:" + name };
		}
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
		case "form":
			return { usage: component(FORM_PREFIX), source: "form" };
		case "fresh":
			return {
				usage: component(FRESH_PREFIX),
				source: "route:" + FRESH_PREFIX,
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
		case "retired":
			return {
				usage: component(target.elementKind),
				source: "el:" + target.elementKind,
			};
		case "stale":
			return {
				usage: component(target.usage || "unknown"),
				source: "el:unknown",
			};
	}
}
