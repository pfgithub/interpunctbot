// The framework as the rest of the bot sees it: built once from the feature list and the
// runtime (runtime.ts), asked by dispatcher.ts for text commands and hooks, by app.ts for
// member hooks and by src/bot/interactions/listen.ts for interactions and src/bot/slash-commands.ts for slash registrations.

import type { GuildId } from "../../lib/snowflake";
import * as d from "discord-api-types/v10";
import { branded } from "./payloads";
import { logger } from "../../observability/log";
import type { UsageResult } from "../../observability/command-usage";
import type { Command } from "./command";
import { collectFor, type Runtime } from "./context";
import {
	runGuildJoinedHooks,
	runMemberAddHooks,
	runMemberRemoveHooks,
	runReadyHooks,
	runBackgroundMessageHooks,
	runMessageHooks,
	runReactionHooks,
	runReactionRemoveHooks,
} from "./events";
import { FeatureRegistry, type Feature } from "./feature";
import { contextMenuPayload, type ContextMenuPayload } from "./menu";
import { handleInteraction } from "./interactions";
import type { Responder } from "./interactions/send";
import { findTarget } from "./interactions/target";
import { seenBy, slashPayloads, type SlashPayload } from "./slash";
import {
	runTextCommand,
	runTextFallbacks,
	type TextFallback,
	type TextMessage,
} from "./text";
import {
	createBackgroundCtx,
	runTimedEvent,
	type BackgroundCtx,
} from "./timers";
import type { PlainLike } from "./i18n";

const log = logger("features");

export class Framework {
	readonly registry: FeatureRegistry;

	constructor(
		private readonly features: readonly Feature[],
		private readonly runtime: Runtime,
		/** the features' registry, where the caller has already built it */
		registry: FeatureRegistry = new FeatureRegistry(features),
	) {
		this.registry = registry;
	}

	/** Every feature's `elementsPurged`: retention is about to delete these element rows. */
	elementsPurged(rows: readonly { kind: string; state: string }[]): void {
		for (const f of this.features) f.elementsPurged?.(rows);
	}

	/** Every feature's message hook (events.ts), before the message is read as a command. */
	messageHooks(
		msg: d.GatewayMessageCreateDispatchData,
		ignored: boolean,
	): Promise<void> {
		return runMessageHooks(
			this.features,
			branded.message(msg),
			ignored,
			(guildId) => this.backgroundCtx(guildId),
		);
	}

	/**
	 * The background message hooks (events.ts), beside the others and the command; resolves
	 * when they're done, never rejects (what they throw is reported).
	 */
	backgroundMessageHooks(
		msg: d.GatewayMessageCreateDispatchData,
		ignored: boolean,
	): Promise<void> {
		return runBackgroundMessageHooks(
			this.features,
			branded.message(msg),
			ignored,
			(guildId) => this.backgroundCtx(guildId),
			(e) =>
				this.runtime.reportError(msg.guild_id, "MessageCreate", e, {
					channel_id: msg.channel_id,
					message_id: msg.id,
				}),
		);
	}

	/** A person's reaction in a guild: the features' reaction hooks until one handles it. */
	reactionHooks(
		reaction: d.GatewayMessageReactionAddDispatchData,
		guildId: string,
	): Promise<boolean> {
		const r = branded.reaction(reaction);
		return runReactionHooks(this.features, r, {
			...this.backgroundCtx(guildId),
			channelId: r.channel_id,
			// the reaction's guild_id, as the dispatcher passes it
			collect: collectFor(this.runtime, guildId as GuildId, r.channel_id),
		});
	}

	/** A person took a reaction off in a guild: every feature's reaction-remove hook. */
	reactionRemoveHooks(
		reaction: d.GatewayMessageReactionRemoveDispatchData,
		guildId: string,
	): Promise<void> {
		const r = branded.reactionRemove(reaction);
		return runReactionRemoveHooks(this.features, r, {
			...this.backgroundCtx(guildId),
			channelId: r.channel_id,
			collect: collectFor(this.runtime, guildId as GuildId, r.channel_id),
		});
	}

	/** Someone joined a guild: every feature's member-join hook. */
	memberAdded(member: d.GatewayGuildMemberAddDispatchData): Promise<void> {
		return runMemberAddHooks(
			this.features,
			branded.memberAdd(member),
			this.backgroundCtx(member.guild_id),
		);
	}

	/** The bot was added to a server: every feature's hook for it; one that fails is reported. */
	guildJoined(guildId: string): Promise<void> {
		return runGuildJoinedHooks(
			this.features,
			this.backgroundCtx(guildId),
			(feature, e) =>
				this.runtime.reportError(
					guildId,
					"guildJoined:" + feature,
					e,
					{},
				),
		);
	}

	/** The gateway is ready: every feature's ready hook; one that fails is logged. */
	ready(): Promise<void> {
		return runReadyHooks(
			this.features,
			{
				discord: this.runtime.discord,
				now: () => this.runtime.now(),
				t: this.runtime.catalog(undefined),
			},
			(feature, e) => log.warn("ready hook failed", { feature, err: e }),
		);
	}

	/** Someone left a guild, or was kicked or banned: every feature's member-leave hook. */
	memberRemoved(data: d.GatewayGuildMemberRemoveDispatchData): Promise<void> {
		return runMemberRemoveHooks(
			this.features,
			branded.memberRemove(data),
			this.backgroundCtx(data.guild_id),
		);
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
	 * Asks the features' text fallbacks (custom commands), then `after`, about text no
	 * command matched; undefined if none answered. `name` is what usage counts it under.
	 * `withoutFeatures` asks only `after` (a message that is only the bot's mention).
	 */
	runTextFallback(
		commandText: string,
		msg: TextMessage,
		opts: {
			after?: readonly TextFallback[];
			withoutFeatures?: true;
		} = {},
	): Promise<{ name: string; result: UsageResult } | undefined> {
		const { after = [], withoutFeatures } = opts;
		return runTextFallbacks(
			this.runtime,
			[...(withoutFeatures ? [] : this.registry.textFallbacks), ...after],
			commandText,
			msg,
		);
	}

	/** Answers an interaction: its handler's answer, or that what was used is gone. */
	handleInteraction(
		i: d.APIInteraction,
		responder: Responder,
	): Promise<void> {
		const target = findTarget(this.registry, i);
		return handleInteraction(this.runtime, i, target, responder);
	}

	slashCommands(
		describe: (dg: PlainLike) => PlainLike,
	): Map<string, SlashPayload> {
		return slashPayloads(
			this.registry,
			this.runtime.catalog(undefined),
			describe,
		);
	}

	/** The context menu commands' registrations: the message commands, then the user commands. */
	contextMenuCommands(): ContextMenuPayload[] {
		return [
			...[...this.registry.messageCommands.values()].map((c) =>
				contextMenuPayload(d.ApplicationCommandType.Message, c, seenBy),
			),
			...[...this.registry.userCommands.values()].map((c) =>
				contextMenuPayload(d.ApplicationCommandType.User, c, seenBy),
			),
		];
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

	/** A ctx for code that runs outside a command in a guild: the hooks (and tests). */
	backgroundCtx(guildId: string): BackgroundCtx {
		return createBackgroundCtx(this.runtime, guildId);
	}
}
