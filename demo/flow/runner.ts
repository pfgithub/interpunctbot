// Runs flows (format.ts) against a fake Discord with a real bot connected to it: builds the
// world, then turns each step into what Discord would send (a MESSAGE_CREATE, an
// INTERACTION_CREATE, a MESSAGE_REACTION_ADD) and waits for the bot to answer. Used by the
// demo server and by tests/scenarios/flows.test.ts.

import {
	ChannelType,
	InteractionResponseType,
	InteractionType,
	MessageType,
} from "discord-api-types/v10";
import {
	ALL_PERMISSIONS,
	Perm,
	snowflake,
	type FakeChannel,
	type FakeDiscord,
	type FakeGuild,
	type FakeMessage,
	type FakeName,
	type FakeRole,
	type FakeUser,
} from "../../tests/harness/fake-discord.ts";
import type { RecordedCall } from "../../tests/harness/fake-discord/protocol.ts";
import {
	describeStep,
	stepKind,
	setupFor,
	stepsFor,
	type Expectation,
	type Flow,
	type Role,
	type MessageRef,
	type Step,
	type StepFields,
	type StepKind,
	type StepOf,
	type World,
	type WorldChannel,
	type WorldOverwrite,
} from "./format.ts";
import {
	allComponents,
	buttonText,
	COMPONENT,
	findButton,
	findSelect,
	messageTranscript,
	pickMessage,
	namePattern,
	plainText,
	type Component,
	type NameKind,
	type Names,
	type ViewMessage,
} from "./view.ts";
import { modalAnswers } from "./modal-answers.ts";
import {
	buildSlashOptions,
	COMMAND,
	OPTION,
	type SlashCommandDef,
} from "./slash.ts";
import { sleep } from "../../src/lib/sleep.ts";
import { waitForBot, type WaitOptions } from "./wait.ts";

/**
 * The world when a flow doesn't set one: an owner, an admin and a member in #general. Its
 * parts also stand in for the ones a flow's world leaves out.
 */
export const DEFAULT_WORLD: World &
	Required<Pick<World, "guild" | "roles" | "channels" | "users">> = {
	guild: "Demo server",
	roles: [{ name: "Admin", permissions: ["Administrator"] }],
	channels: [{ name: "general" }],
	users: [
		{ name: "owner", owner: true },
		{ name: "admin", roles: ["Admin"] },
		{ name: "member" },
	],
};

type EntityKind = "user" | "channel" | "role" | "mentionable";

const OPTION_KINDS = new Map<number, EntityKind>([
	[OPTION.CHANNEL, "channel"],
	[OPTION.ROLE, "role"],
	[OPTION.MENTIONABLE, "mentionable"],
]);

/** What a slash option of this type (user, channel, role, mentionable) names. */
export function optionKind(type: number): EntityKind {
	return OPTION_KINDS.get(type) ?? "user";
}

/** What the fake's names say an id is, as the view's names say it. */
/** The fake's kinds of names (FakeName) as messages name them; a guild isn't one. */
const NAME_KINDS = new Map<FakeName["kind"], NameKind>([
	["user", "user"],
	["channel", "channel"],
	["dm", "channel"],
	["role", "role"],
	["emoji", "emoji"],
]);

const SELECT_KINDS = new Map<number, EntityKind>([
	[COMPONENT.CHANNEL_SELECT, "channel"],
	[COMPONENT.ROLE_SELECT, "role"],
	[COMPONENT.MENTIONABLE_SELECT, "mentionable"],
]);

/** What an entity select of this component type chooses. */
function selectKind(type: number): EntityKind {
	return SELECT_KINDS.get(type) ?? "user";
}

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

/** Who acts in a step, and where. */
type At = { as: string; user: FakeUser; channel: FakeChannel };

/** What a step sent: its interaction, and the message it was on. */
type Sent = { interaction?: { id: string }; source?: FakeMessage };

/** A form's answers by field label (or custom_id). */
type FormAnswers = Record<string, string | boolean | string[]>;

/** What a user typed and hasn't sent (`chat`, in channel `in`), and filled in a form and hasn't submitted. */
export type UserDrafts = {
	chat?: Step;
	in?: string;
	form?: Record<string, unknown>;
};

/** A click, select, react or menu found no message with what it needs. */
class NothingToActOn extends Error {}

/**
 * An image posted with a message (a `send` step's `picture`): signed as Discord's are. Its
 * link is the same every run (the ids in it aren't the channel's) so that what the bot
 * makes of it, design codes included, can be snapshotted.
 */
function picture(filename: string) {
	const url = `https://cdn.discordapp.com/attachments/1180000000000000000/1190000000000000000/${filename}?ex=69f0a1b2&is=69ef5032&hm=3e1f9c0d7a&`;
	return {
		id: "1190000000000000000",
		filename,
		size: 48213,
		url,
		proxy_url: url.replace("cdn.discordapp.com", "media.discordapp.net"),
		content_type: "image/png",
		width: 960,
		height: 320,
	};
}

/** A modal the bot opened for a user, until they submit it. */
type OpenModal = {
	data: { custom_id: string; title: string; components: Component[] };
	channel: FakeChannel;
	message?: FakeMessage;
};

const REPLY: number = MessageType.Reply;

const CHANNEL_TYPES = {
	text: ChannelType.GuildText,
	category: ChannelType.GuildCategory,
	announcement: ChannelType.GuildAnnouncement,
} as const;

const PERMS = new Map(Object.entries(Perm));
function permissions(names: string[] = [], what: string): bigint {
	let p = 0n;
	for (const n of names) {
		const bit = PERMS.get(n);
		if (bit === undefined)
			throw new Error(`${what}: unknown permission ${n}`);
		p |= bit;
	}
	return p;
}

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
		readonly wait: WaitOptions = {},
	) {}

	/** Build the world, deliver it to the bot and run its setup steps (`side`'s). */
	async start(side: Role = "after"): Promise<StepResult[]> {
		const d = this.discord;
		const w = this.world;
		d.storeInteractionReplies = true;
		const users = w.users ?? DEFAULT_WORLD.users;
		const ownerSpec = users.find((u) => u.owner) ?? users[0];
		if (!ownerSpec) throw new Error("world: no users");
		const owner = d.createUser(ownerSpec.name);
		this.guild = d.createGuild({
			name: w.guild ?? DEFAULT_WORLD.guild,
			owner,
			botPermissions:
				w.botPermissions === undefined || w.botPermissions === "all"
					? ALL_PERMISSIONS & ~Perm.Administrator
					: permissions(w.botPermissions, "botPermissions"),
		});
		const g = this.guild;
		for (const r of w.roles ?? DEFAULT_WORLD.roles) {
			const role = g.addRole(
				r.name,
				permissions(r.permissions, `role ${r.name}`),
			);
			if (r.mentionable) g.setRoleMentionable(role, true);
			this.roles.set(r.name, role);
		}
		if (w.botRoleOnTop) {
			this.botRole().position =
				Math.max(...g.roles.map((r) => r.position)) + 1;
		}
		for (const u of users) {
			const user = u === ownerSpec ? owner : d.createUser(u.name);
			this.users.set(u.name, user);
			g.addMember(
				user,
				(u.roles ?? []).map((name) => this.role(name)),
			);
		}
		const channels = w.channels ?? DEFAULT_WORLD.channels;
		// categories first, so channels can be put in them
		const ordered = [
			...channels.filter((c) => c.type === "category"),
			...channels.filter((c) => c.type !== "category"),
		];
		for (const c of ordered) this.addChannel(c);
		for (const e of w.emojis ?? []) this.emojis.set(e, d.addEmoji(g, e));
		for (const m of w.messages ?? [])
			d.existingMessage(
				this.channel(m.in),
				this.user(m.from),
				this.expand(m.content),
			);
		this.current = {
			as: users.find((u) => !u.owner)?.name ?? ownerSpec.name,
			in: channels.find((c) => c.type !== "category")?.name ?? "",
		};
		const mark = d.mark();
		d.deliverGuild(g);
		await waitForBot(d, mark, { firstMs: 300, ...this.wait });
		const results: StepResult[] = [];
		for (const step of setupFor(w, side)) {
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

	/** The bot's own role (the fake gives it the bot's name). */
	private botRole(): FakeRole {
		const name = this.discord.botUser.username;
		const r = this.guild.roles.find((x) => x.name === name);
		if (!r) throw new Error(`the bot has no role "${name}"`);
		return r;
	}

	/** Adds a world channel (after delivery, a channel someone made: CHANNEL_CREATE). */
	private addChannel(c: WorldChannel): FakeChannel {
		return this.guild.addChannel(c.name, {
			type: CHANNEL_TYPES[c.type ?? "text"],
			...(c.parent ? { parent_id: this.channel(c.parent).id } : {}),
			...(c.topic ? { topic: c.topic } : {}),
			overwrites: this.overwrites(c.overwrites, `#${c.name}`),
		});
	}

	private overwrites(list: WorldOverwrite[] = [], what: string) {
		return list.map((o) => ({
			...this.overwriteTarget(o.for),
			allow: permissions(o.allow, what),
			deny: permissions(o.deny, what),
		}));
	}

	private overwriteTarget(name: string): { id: string; type: 0 | 1 } {
		if (name === "@everyone") return { id: this.guild.id, type: 0 };
		if (name === "@bot")
			return {
				id: this.botRole().id,
				type: 0,
			};
		if (this.roles.has(name)) return { id: this.role(name).id, type: 0 };
		return { id: this.user(name).id, type: 1 };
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

	/**
	 * A flow's text as a transcript shows it, to find in one: templates filled in, then
	 * mentions and custom emoji as their names ("{member}" is "@member").
	 */
	private asShown(text: string, names: Names): string {
		return plainText(this.expand(text), names);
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
		const names: Names = {};
		for (const [id, n] of this.discord.names) {
			const kind = NAME_KINDS.get(n.kind);
			if (!kind) continue; // a guild: messages never name one
			const name = n.name;
			names[id] = {
				kind,
				name:
					kind === "user" && name === "bot"
						? this.discord.botUser.username
						: name,
			};
		}
		return names;
	}

	/** What the demo shows of a message. */
	view(m: FakeMessage): ViewMessage {
		const d = this.discord;
		const nameOf = (id: string, fallback: string) => {
			if (id === d.botUser.id) return d.botUser.username;
			const n = d.names.get(id);
			return n?.kind === "user" ? n.name : fallback;
		};
		const meta = m.interaction_metadata as
			| {
					user: { id: string };
					name?: string;
					interacted_message_id?: string;
			  }
			| undefined;
		// a reply, or (as Discord shows it) the answer to a component on a message
		const refId =
			m.type === REPLY
				? (m.message_reference as { message_id: string } | undefined)
						?.message_id
				: meta?.interacted_message_id;
		const replied = refId ? d.messages.get(refId) : undefined;
		const pings = d.pingsOf(m);
		return {
			id: m.id,
			channelId: m.channel_id,
			author: {
				id: m.author.id,
				name: nameOf(m.author.id, m.author.username),
				bot: !!m.author.bot,
			},
			content: m.content,
			embeds: m.embeds as ViewMessage["embeds"],
			components: m.components as Component[],
			attachments: m.attachments,
			...(m.poll ? { poll: m.poll as ViewMessage["poll"] } : {}),
			flags: m.flags,
			reactions: m.reactions.map((r) => {
				const custom = /^(\w+):\d+$/.exec(r.emoji);
				return {
					emoji: custom ? `:${custom[1]}:` : r.emoji,
					count: r.user_ids.length,
					users: r.user_ids.map((id) => nameOf(id, id)),
				};
			}),
			edited: m.edited_timestamp != null,
			...(d.ephemeralFor.has(m.id)
				? { ephemeralFor: d.ephemeralFor.get(m.id) }
				: {}),
			...(meta
				? {
						interaction: {
							user: nameOf(meta.user.id, "someone"),
							...(meta.name ? { name: meta.name } : {}),
						},
					}
				: {}),
			...(refId
				? {
						reply:
							replied && !replied.deleted
								? {
										author: nameOf(
											replied.author.id,
											replied.author.username,
										),
										bot: !!replied.author.bot,
										content: replied.content,
										ping: pings.users.includes(
											replied.author.id,
										),
									}
								: { deleted: true as const },
					}
				: {}),
			pings,
			timestamp: m.timestamp,
			type: m.type,
		};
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

	/** The message a step acts on (see MessageRef). */
	private pick(
		{ channel, user }: At,
		ref: MessageRef | undefined,
		has: (v: ViewMessage) => boolean,
		what: string,
	): FakeMessage {
		const m = pickMessage(
			this.messagesFor(channel, user).reverse(),
			(x) => this.view(x),
			ref,
			has,
			this.names(),
		);
		if (!m)
			throw new NothingToActOn(
				`no message with ${what} in #${channel.name}` +
					(ref ? ` matching ${JSON.stringify(ref)}` : ""),
			);
		return m;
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
			await sleep(s.pause);
			return {};
		}
		if (kind === "nothing") return {};
		if (kind === "giveUp") {
			this.gaveUp = s.giveUp;
			return {};
		}
		const channel = this.channel(where);
		if (kind === "expect") {
			this.check(s.expect, channel, user);
			return {};
		}
		if (kind === "enter") return this.runStep(this.typedStep(as));
		if (
			s.draft &&
			(kind === "send" || kind === "slash" || kind === "submit")
		) {
			this.saveDraft(kind, s, as, where);
			return {};
		}
		const mark = this.discord.mark();
		const sent = this.act(kind, s, { as, user, channel });
		if (step.wait === false) {
			if (sent.interaction)
				this.noteModalWhenAnswered(
					sent.interaction,
					{ as, channel },
					sent.source,
				);
			return {};
		}
		const waited = await waitForBot(this.discord, mark, this.wait);
		if (sent.interaction)
			this.noteOpenedModal(
				sent.interaction,
				{ as, channel },
				sent.source,
			);
		return waited.timedOut ? { timedOut: true } : {};
	}

	/** What a `draft` send or slash typed in `as`'s chat box, as the step Enter sends. */
	private typedStep(as: string): Step {
		const typed = this.chatDrafts.get(as);
		if (!typed)
			throw new Error(
				`${as} has typed nothing to send (a send or slash step with "draft": true first)`,
			);
		this.chatDrafts.delete(as);
		return { ...typed.step, as, in: typed.in };
	}

	/** A `draft` step: what it typed or filled in waits for an `enter` or a `submit`. */
	private saveDraft(
		kind: StepKind,
		s: StepFields,
		as: string,
		where: string,
	): void {
		if (kind === "submit") {
			if (!this.modals.has(as))
				throw new NothingToActOn(`no form is open for ${as}`);
			this.formDrafts.set(as, this.answersSoFar(as, s.submit));
			return;
		}
		// what Enter would send must be sendable: a slash command's options are checked now
		if (kind === "slash") this.slashOptions(s.slash, s.options);
		const { draft: _draft, ...rest } = s;
		this.chatDrafts.set(as, { step: rest, in: where });
	}

	/** What a draft submit filled in for `as`, then `more`. */
	private answersSoFar(as: string, more: FormAnswers): FormAnswers {
		return Object.assign(
			Object.create(null) as FormAnswers,
			this.formDrafts.get(as),
			more,
		);
	}

	/** Sends Discord what the step does; returns the interaction it made, if any. */
	private act(kind: StepKind, s: StepFields, at: At): Sent {
		const d = this.discord;
		switch (kind) {
			case "send":
				d.userSends(
					at.channel,
					at.user,
					this.expand(s.send),
					s.picture ? { attachments: [picture(s.picture)] } : {},
				);
				return {};
			case "slash": {
				const { name, options } = this.slashOptions(s.slash, s.options);
				return {
					interaction: d.slashCommand(
						at.channel,
						at.user,
						name,
						options,
					),
				};
			}
			case "click":
				return this.click(s, at);
			case "select":
				return this.select(s, at);
			case "submit":
				return this.submit(s.submit, at);
			case "react":
				this.react(s, at);
				return {};
			case "menu": {
				// Discord has no message commands on ephemeral messages
				const msg = this.pickShared(at, s.on);
				this.command(s.menu, COMMAND.MESSAGE);
				return { interaction: d.messageCommand(msg, at.user, s.menu) };
			}
			case "join": {
				if (this.users.has(s.join))
					throw new Error(`there is already a user "${s.join}"`);
				const joined = d.createUser(s.join);
				this.users.set(s.join, joined);
				this.guild.addMember(joined);
				return {};
			}
			case "leave":
				d.memberLeaves(this.guild, this.user(s.leave));
				return {};
			case "createChannel": {
				const c = s.createChannel;
				if (this.guild.channels.some((x) => x.name === c.name))
					throw new Error(`there is already a channel "${c.name}"`);
				this.addChannel(c);
				return {};
			}
			case "editPermissions": {
				const { channel: name, overwrites } = s.editPermissions;
				this.guild.setOverwrites(
					this.channel(name),
					this.overwrites(overwrites, `#${name}`),
				);
				return {};
			}
			default:
				throw new Error(`${kind} sends Discord nothing`);
		}
	}

	private click(s: StepOf<"click">, at: At): Sent {
		const button = (v: ViewMessage) =>
			typeof s.click === "number"
				? allComponents(v.components).filter(
						(c) => c.type === COMPONENT.BUTTON,
					)[s.click - 1]
				: findButton(v, s.click);
		const source = this.pick(
			at,
			s.on,
			(v) => !!button(v),
			`a button "${s.click}"`,
		);
		const b = button(this.view(source))!; // pick checked it
		if (b.url) throw new Error(`[${s.click}] is a link (${b.url})`);
		if (b.disabled) throw new Error(`[${s.click}] is disabled`);
		return {
			interaction: this.discord.clickButton(
				source,
				at.user,
				b.custom_id!,
			),
			source,
		};
	}

	private select(s: StepOf<"select">, at: At): Sent {
		const source = this.pick(
			at,
			s.on,
			(v) => !!findSelect(v, s.placeholder),
			"a select menu",
		);
		const sel = findSelect(this.view(source), s.placeholder)!; // pick checked it
		const { values, resolved } = this.selectValues(sel, s.select);
		return {
			interaction: this.discord.chooseInSelect(
				source,
				at.user,
				sel.custom_id!,
				values,
				resolved,
			),
			source,
		};
	}

	/** Submits the form open for `at.as`: what a draft step filled in, then `answers`. */
	private submit(answers: FormAnswers, at: At): Sent {
		const d = this.discord;
		const modal = this.modals.get(at.as);
		if (!modal) throw new NothingToActOn(`no form is open for ${at.as}`);
		this.modals.delete(at.as);
		const all = this.answersSoFar(at.as, answers);
		this.formDrafts.delete(at.as);
		// Discord sends what selects chose and the uploaded files in `resolved`
		const attachments: Record<string, unknown> = {};
		const chosen: { type: number; value: string }[] = [];
		const components = modalAnswers(modal.data.components, all, {
			attach: (filename) => {
				const id = snowflake();
				const url = `https://cdn.discordapp.com/ephemeral-attachments/${at.channel.id}/${id}/${filename}`;
				attachments[id] = {
					id,
					filename,
					size: 1024,
					url,
					proxy_url: url,
				};
				return id;
			},
			entity: (type, name) => {
				const id = this.entity(selectKind(type), name);
				chosen.push({ type: this.optionType(id), value: id });
				return id;
			},
		});
		const resolved = {
			...((d.resolvedFor(this.guild, chosen) as object | undefined) ??
				{}),
			...(Object.keys(attachments).length ? { attachments } : {}),
		};
		return {
			interaction: d.interact(
				InteractionType.ModalSubmit,
				modal.channel,
				at.user,
				{
					custom_id: modal.data.custom_id,
					components,
					...(Object.keys(resolved).length ? { resolved } : {}),
				},
				modal.message ? { message: modal.message } : {},
			),
			source: modal.message,
		};
	}

	private react(s: StepOf<"react">, at: At): void {
		// Discord has no reactions on ephemeral messages
		const msg = this.pickShared(at, s.on);
		const custom = /^:(\w+):$/.exec(s.react);
		const emoji = custom ? this.emojis.get(custom[1]!) : undefined;
		if (custom && !emoji)
			throw new Error(`no custom emoji ${s.react} in the world`);
		this.discord.userReacts(msg, at.user, emoji ?? s.react);
	}

	/** The message a react or menu step acts on: one everyone sees. */
	private pickShared(at: At, ref: MessageRef | undefined): FakeMessage {
		return this.pick(
			at,
			ref,
			(v) => !v.ephemeralFor,
			"a message that isn't ephemeral",
		);
	}

	/**
	 * For a step that doesn't wait: notes the form the bot opens once it answers
	 * `interaction` (noteOpenedModal), whenever that is.
	 */
	private noteModalWhenAnswered(
		interaction: { id: string },
		at: { as: string; channel: FakeChannel },
		source: FakeMessage | undefined,
	): void {
		const onCall = (call: RecordedCall) => {
			if (
				call.route !==
					"POST /interactions/:interaction/:token/callback" ||
				call.params.interaction !== interaction.id
			)
				return;
			this.discord.off("call", onCall);
			this.noteOpenedModal(interaction, at, source);
		};
		this.discord.on("call", onCall);
	}

	/** A form the bot opened in answer to `interaction`: `at.as` has it open now. */
	private noteOpenedModal(
		interaction: { id: string },
		at: { as: string; channel: FakeChannel },
		source: FakeMessage | undefined,
	): void {
		const responses = (this.discord.interactionResponses.get(
			interaction.id,
		) ?? []) as { kind: string; type?: number; data: OpenModal["data"] }[];
		const opened = responses.find(
			(r) =>
				r.kind === "callback" &&
				r.type === InteractionResponseType.Modal,
		);
		if (!opened) return;
		this.formDrafts.delete(at.as);
		this.modals.set(at.as, {
			data: opened.data,
			channel: at.channel,
			...(source ? { message: source } : {}),
		});
	}

	/** A slash step's command name and the options Discord sends ("ticket set" → ticket, [set]). */
	private slashOptions(
		slash: string,
		options: Record<string, string | number | boolean> = {},
	) {
		const [name = "", ...path] = slash.replace(/^\//, "").split(/\s+/);
		const cmd = this.command(name, COMMAND.SLASH);
		return {
			name,
			options: buildSlashOptions(cmd, path, options, (type, value) =>
				this.entity(optionKind(type), value),
			),
		};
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
		const commands = [
			...this.discord.registeredCommands.values(),
		] as SlashCommandDef[];
		const cmd = commands.find(
			(c) => c.name === name && (c.type ?? COMMAND.SLASH) === type,
		);
		if (!cmd)
			throw new Error(
				`the bot registered no ${type === COMMAND.MESSAGE ? "message command" : "slash command"} "${name}"`,
			);
		return cmd;
	}

	/** An id for an option or select value naming a user, channel or role. */
	entity(kind: EntityKind, value: string): string {
		if (/^\d{17,20}$/.test(value)) return value;
		const name = value.replace(/^[@#]/, "");
		if (kind === "channel") return this.channel(name).id;
		if (kind === "role") return this.role(name).id;
		if (kind === "mentionable")
			return this.users.has(name)
				? this.user(name).id
				: this.role(name).id;
		return this.user(name).id;
	}

	/** The values and `resolved` Discord sends for a select. */
	private selectValues(sel: Component, chosen: string[]) {
		if (sel.type === COMPONENT.STRING_SELECT) {
			const values = chosen.map((c) => {
				const o = (sel.options ?? []).find(
					(x) => x.label === c || x.value === c,
				);
				if (!o)
					throw new Error(
						`no option "${c}" (there are ${(sel.options ?? []).map((x) => x.label).join(", ")})`,
					);
				return o.value;
			});
			return { values, resolved: undefined };
		}
		const values = chosen.map((c) => this.entity(selectKind(sel.type), c));
		// Discord's `resolved` has the same shape as for slash command options
		const resolved = this.discord.resolvedFor(
			this.guild,
			values.map((v) => ({ type: this.optionType(v), value: v })),
		);
		return { values, resolved };
	}

	/** The slash option type (user, channel or role) of an id, for `resolved`. */
	private optionType(id: string): number {
		if (this.discord.channels.has(id)) return OPTION.CHANNEL;
		if (this.guild.roles.some((r) => r.id === id)) return OPTION.ROLE;
		return OPTION.USER;
	}

	private check(e: Expectation, channel: FakeChannel, user: FakeUser) {
		if (e.channel) this.channel(e.channel);
		if (e.last) {
			const m = this.messagesFor(channel, user).at(-1);
			if (!m) throw new Error(`#${channel.name} is empty`);
			const v = this.view(m);
			const text = messageTranscript(v, this.names());
			const fail = (why: string) => {
				throw new Error(`${why}; the last message is:\n${text}`);
			};
			const want = e.last;
			if (want.from === "bot" && !v.author.bot) fail("not from the bot");
			if (want.from && want.from !== "bot" && v.author.name !== want.from)
				fail(`not from ${want.from}`);
			for (const c of [want.contains ?? []].flat()) {
				const shown = this.asShown(c, this.names());
				if (!text.includes(shown))
					fail(`it doesn't contain "${shown}"`);
			}
			if (
				want.ephemeral !== undefined &&
				want.ephemeral !== !!v.ephemeralFor
			)
				fail(want.ephemeral ? "not ephemeral" : "ephemeral");
			if (want.buttons) {
				const labels = allComponents(v.components)
					.filter((c) => c.type === COMPONENT.BUTTON)
					.map((b) => `[${buttonText(b)}]`);
				const expected = want.buttons.map((b) => `[${b}]`);
				if (JSON.stringify(labels) !== JSON.stringify(expected))
					fail(
						`buttons ${labels.join(" ")}, not ${expected.join(" ")}`,
					);
			}
		}
	}
}

/**
 * Plays `flow`'s path for `role` (a story's before or after; plain flows: all steps) in a new
 * guild; stops at the first failed step.
 */
export async function runFlow(
	discord: FakeDiscord,
	flow: Flow,
	wait: WaitOptions = {},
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
