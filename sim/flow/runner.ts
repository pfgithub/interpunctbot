// Runs flows (format.ts) against a fake Discord with a real bot connected to it: builds the
// world, then turns each step into what Discord would send (a MESSAGE_CREATE, an
// INTERACTION_CREATE, a MESSAGE_REACTION_ADD) and waits for the bot to answer. Used by the
// demo server and by tests/scenarios/flows.test.ts.

import type {
	FakeChannel,
	FakeDiscord,
	FakeGuild,
	FakeMessage,
	FakeRole,
	FakeUser,
} from "../fake-discord.ts";
import {
	describeStep,
	stepKind,
	setupFor,
	stepsFor,
	type Flow,
	type Role,
	type Step,
	type StepFields,
	type World,
} from "./format.ts";
import {
	messageTranscript,
	namePattern,
	type Names,
	type ViewMessage,
} from "./view.ts";
import { entityId, findCommand, type EntityKind } from "./entities.ts";
import { messageNames, viewMessage } from "./message-view.ts";
import { buildWorld, DEFAULT_WORLD } from "./world.ts";
import {
	noteModalWhenAnswered,
	noteOpenedModal,
	saveDraft,
	typedStep,
	type FormAnswers,
	type OpenModal,
} from "./forms.ts";
import { act, check } from "./steps.ts";
import { NothingToActOn } from "./target.ts";
import type { SlashCommandDef } from "./slash.ts";
import { sleep } from "../../src/lib/sleep.ts";
import { waitForBot, type WaitOptions } from "../fake-discord/waiting.ts";

export type StepResult = {
	step: Step;
	text: string;
	ms: number;
} & (
	| {
			ok: true;
			/** the bot was still busy when the wait gave up */
			timedOut?: true;
			/** an optional step that found nothing to act on, or one after a giveUp */
			skipped?: true;
			error?: undefined;
	  }
	| { ok: false; error: string; timedOut?: undefined; skipped?: undefined }
);

/** What a user typed and hasn't sent (`chat`, in channel `in`), and filled in a form and hasn't submitted. */
export type UserDrafts = {
	chat?: Step;
	in?: string;
	form?: Record<string, unknown>;
};

/**
 * How a flow waits: for the bot after each step (waitForBot), and in a pause step, its time
 * divided by `timerScale`, the bot's (useBot({ timerScale }), so a pause still outlasts the
 * bot's timer it waits for.
 */
export type FlowWaits = WaitOptions & { timerScale?: number };

/** A world built in a fake Discord, and the steps a flow takes in it. */
export class FlowSession {
	guild!: FakeGuild;
	readonly users = new Map<string, FakeUser>();
	readonly roles = new Map<string, FakeRole>();
	readonly emojis = new Map<string, { id: string; name: string }>();
	/** open modals by user name */
	readonly modals = new Map<string, OpenModal>();
	/** what a user typed in a channel's chat box with a `draft` step: an `enter` sends it */
	readonly chatDrafts = new Map<string, { step: Step; in: string }>();
	/** the answers a user filled in their open form with a `draft` submit */
	readonly formDrafts = new Map<string, FormAnswers>();
	/** the user and channel of the last step (the defaults for the next) */
	current?: { as: string; in: string };
	/** why this side's story path gave up (giveUp); its later steps are skipped */
	gaveUp?: string;

	constructor(
		readonly discord: FakeDiscord,
		readonly world: World = DEFAULT_WORLD,
		readonly wait: FlowWaits = {},
	) {}

	/** Build the world, deliver it to the bot and run its setup steps (`side`'s). */
	async start(side: Role = "after"): Promise<StepResult[]> {
		const d = this.discord;
		d.storeInteractionReplies = true;
		buildWorld(this);
		d.deliverGuild(this.guild);
		await waitForBot(d, this.wait);
		const results: StepResult[] = [];
		for (const step of setupFor(this.world, side)) {
			const r = await this.run(step);
			results.push(r);
			if (!r.ok) break;
		}
		return results;
	}

	user(name: string): FakeUser {
		const u = this.users.get(name);
		if (!u)
			throw new Error(
				`no user "${name}" (the world has ${[...this.users.keys()].join(", ")})`,
			);
		return u;
	}

	role(name: string): FakeRole {
		if (name === "@everyone") return this.guild.everyone;
		const r = this.roles.get(name);
		if (!r) throw new Error(`no role "${name}"`);
		return r;
	}

	/** The channel called `name` (templates expanded; `*` matches anything), newest first. */
	channel(name: string): FakeChannel {
		const want = this.expand(name);
		const re = namePattern(want);
		const live = [...this.discord.channels.values()].filter(
			(c) => c.guild_id === this.guild.id && re.test(c.name),
		);
		const c = live.at(-1);
		if (!c)
			throw new Error(
				`no channel "${want}" (there are ${[
					...this.discord.channels.values(),
				]
					.filter((x) => x.guild_id === this.guild.id)
					.map((x) => x.name)
					.join(", ")})`,
			);
		return c;
	}

	/**
	 * Fill in templates: {name} is a user's mention and {name.id} their id ({bot}: the
	 * bot's, unless a user has that name), {#channel} and
	 * {#channel.id}, {@role} and {@role.id}, {:emoji:}, {guild.id}. Anything else in braces
	 * stays as it is (the bot's own placeholders, like {Mention}).
	 */
	expand(text: string): string {
		return text.replace(
			// the emoji form first: the general form would take {:pog:} for a member's name
			/\{:(\w+):\}|\{([#@]?)([^{}]+?)(\.id)?\}/g,
			(all, emoji: string, sigil: string, name: string, id: string) => {
				if (emoji) {
					const e = this.emojis.get(emoji);
					return e ? `<:${e.name}:${e.id}>` : all;
				}
				if (!sigil && name === "guild" && id) return this.guild.id;
				if (sigil === "#") {
					try {
						const c = this.channel(name);
						return id ? c.id : `<#${c.id}>`;
					} catch {
						return all;
					}
				}
				if (sigil === "@") {
					const r =
						name === "everyone"
							? this.guild.everyone
							: this.roles.get(name);
					if (!r) return all;
					return id ? r.id : `<@&${r.id}>`;
				}
				const u =
					this.users.get(name) ??
					(name === "bot" ? this.discord.botUser : undefined);
				if (!u) return all;
				return id ? u.id : `<@${u.id}>`;
			},
		);
	}

	/** Messages in a channel that `user` sees (everyone's ephemeral ones without), oldest first. */
	messagesFor(channel: FakeChannel, user?: FakeUser): FakeMessage[] {
		return [...this.discord.messages.values()]
			.filter((m) => {
				if (m.channel_id !== channel.id || m.deleted) return false;
				const only = this.discord.ephemeralFor.get(m.id);
				return !only || !user || only === user.id;
			})
			.sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1));
	}

	/** Names of everything with an id, for messageTranscript. */
	names(): Names {
		return messageNames(this.discord);
	}

	/** What the demo shows of a message. */
	view(m: FakeMessage): ViewMessage {
		return viewMessage(this.discord, m);
	}

	/** The channel as text, as `user` sees it, or with everyone's ephemeral messages. */
	transcript(channel: string, user?: string): string {
		const names = this.names();
		return this.messagesFor(
			this.channel(channel),
			user === undefined ? undefined : this.user(user),
		)
			.map((m) => messageTranscript(this.view(m), names))
			.join("\n");
	}

	/** Run one step; never throws (a failed step has ok: false). */
	async run(step: Step): Promise<StepResult> {
		const started = Date.now();
		let text = "";
		try {
			text = describeStep(step);
			// a story's path that gave up: the rest of it is skipped
			if (this.gaveUp !== undefined)
				return { step, text, ok: true, skipped: true, ms: 0 };
			const r = await this.runStep(step);
			return { step, text, ok: true, ms: Date.now() - started, ...r };
		} catch (e) {
			if (step.optional && e instanceof NothingToActOn)
				return {
					step,
					text,
					ok: true,
					skipped: true,
					ms: Date.now() - started,
				};
			return {
				step,
				text,
				ok: false,
				error: (e as Error).message,
				ms: Date.now() - started,
			};
		}
	}

	private async runStep(step: Step): Promise<{ timedOut?: true }> {
		const kind = stepKind(step);
		const as = step.as ?? this.current?.as;
		const where = step.in ?? this.current?.in;
		if (as === undefined || where === undefined)
			throw new Error("the world isn't built yet: start() first");
		const user = this.user(as);
		this.current = { as, in: where };
		const s = step as StepFields;
		// the steps that send Discord nothing
		if (kind === "pause") {
			await sleep(s.pause / (this.wait.timerScale ?? 1));
			return {};
		}
		if (kind === "nothing") return {};
		if (kind === "giveUp") {
			this.gaveUp = s.giveUp;
			return {};
		}
		const channel = this.channel(where);
		if (kind === "expect") {
			check(this, s.expect, channel, user);
			return {};
		}
		if (kind === "enter") return this.runStep(typedStep(this, as));
		if (
			s.draft &&
			(kind === "send" || kind === "slash" || kind === "submit")
		) {
			saveDraft(this, kind, s, as, where);
			return {};
		}
		const sent = act(this, kind, s, { as, user, channel });
		if (step.wait === false) {
			if (sent.interaction)
				noteModalWhenAnswered(
					this,
					sent.interaction,
					{ as, channel },
					sent.source,
				);
			return {};
		}
		const waited = await waitForBot(this.discord, this.wait);
		if (sent.interaction)
			noteOpenedModal(
				this,
				sent.interaction,
				{ as, channel },
				sent.source,
			);
		return waited.timedOut ? { timedOut: true } : {};
	}

	/** The user closed their form without submitting it. */
	dismiss(user: string): void {
		this.modals.delete(user);
		this.formDrafts.delete(user);
	}

	/** What each user has typed and not sent, filled in and not submitted. */
	drafts(): Record<string, UserDrafts> {
		const out = Object.create(null) as Record<string, UserDrafts>;
		for (const [u, d] of this.chatDrafts)
			out[u] = { chat: d.step, in: d.in };
		for (const [u, f] of this.formDrafts) out[u] = { ...out[u], form: f };
		return out;
	}

	/** A registered application command: a slash command, or a message command (Apps). */
	command(name: string, type: number): SlashCommandDef {
		return findCommand(this, name, type);
	}

	/** An id for an option or select value naming a user, channel or role. */
	entity(kind: EntityKind, value: string): string {
		return entityId(this, kind, value);
	}
}

/**
 * Plays `flow`'s path for `role` (a story's before or after; plain flows: all steps) in a new
 * guild; stops at the first failed step.
 */
export async function runFlow(
	discord: FakeDiscord,
	flow: Flow,
	wait: FlowWaits = {},
	role: Role = "after",
): Promise<{
	session: FlowSession;
	results: StepResult[];
	failed?: StepResult;
}> {
	const session = new FlowSession(discord, flow.world ?? DEFAULT_WORLD, wait);
	if (flow.allowPings) discord.allowPings();
	const results = await session.start(role);
	if (!results.some((r) => !r.ok))
		for (const step of stepsFor(flow, role)) {
			const r = await session.run(step);
			results.push(r);
			if (!r.ok) break;
		}
	return { session, results, failed: results.find((r) => !r.ok) };
}
