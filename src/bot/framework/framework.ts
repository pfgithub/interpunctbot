// The framework as the rest of the bot sees it: built once from the feature list and the
// runtime (runtime.ts), asked by index.ts for text commands and by SlashCommandManager.ts
// for interactions and slash registrations, next to the old router and libfancy.

import type * as d from "discord-api-types/v10";
import type { UsageResult } from "../../usage";
import type { Command } from "./command";
import type { Runtime } from "./context";
import { Registry, type Feature } from "./feature";
import { findTarget, handleInteraction, type Responder } from "./interactions";
import { slashPayloads, type SlashPayload } from "./slash";
import { runTextCommand, runTextFallbacks, type TextMessage } from "./text";
import {
	makeBackgroundCtx,
	makeEventCtx,
	runTimedEvent,
	type BackgroundCtx,
	type EventCtx,
} from "./timers";

export class Framework {
	readonly registry: Registry;

	constructor(
		features: readonly Feature[],
		private readonly runtime: Runtime,
	) {
		this.registry = new Registry(features);
	}

	/** Every text command name (aliases too). */
	textCommandNames(): string[] {
		return [...this.registry.text.keys()];
	}

	textCommand(name: string): Command | undefined {
		return this.registry.text.get(name);
	}

	/** Runs a text command; `argText` is the message after the command's name. */
	runText(
		cmd: Command,
		argText: string,
		msg: TextMessage,
		prefix: string,
	): Promise<UsageResult> {
		return runTextCommand(this.runtime, cmd, argText, msg, prefix);
	}

	/**
	 * Asks the features' text fallbacks (custom commands) about text no command matched;
	 * undefined if none answered. `name` is what usage counts it under.
	 */
	runTextFallback(
		commandText: string,
		msg: TextMessage,
	): Promise<{ name: string; result: UsageResult } | undefined> {
		return runTextFallbacks(
			this.runtime,
			this.registry.textFallbacks,
			commandText,
			msg,
		);
	}

	/** Handles the interaction if it's for a framework handler; false if it isn't. */
	handleInteraction(
		i: d.APIInteraction,
		responder: () => Responder,
	): false | Promise<void> {
		const target = findTarget(this.registry, i);
		if (!target) return false;
		return handleInteraction(this.runtime, i, target, responder());
	}

	slashCommands(describe: (dg: string) => string): Map<string, SlashPayload> {
		return slashPayloads(this.registry, describe);
	}

	/** Runs a timed event the scheduler took from the database or a timer. */
	runTimedEvent(
		guildId: string,
		kind: string,
		data: unknown,
		due: number,
	): Promise<void> {
		return runTimedEvent(
			this.runtime,
			this.registry.timedEvents,
			guildId,
			kind,
			data,
			due,
		);
	}

	/** A ctx for old code that calls into a feature (until its caller is ported). */
	backgroundCtx(guildId: string): BackgroundCtx {
		return makeBackgroundCtx(this.runtime, guildId);
	}

	/** The ctx for the event hooks of a gateway event in a guild, or in DMs (events.ts). */
	eventCtx(guildId: string | undefined): EventCtx {
		return makeEventCtx(this.runtime, guildId);
	}
}
