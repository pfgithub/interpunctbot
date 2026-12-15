// Runs flows (flow.ts) against a fake Discord with a real bot connected to it: builds the
// world, then turns each step into what Discord would send (a MESSAGE_CREATE, an
// INTERACTION_CREATE, a MESSAGE_REACTION_ADD) and waits for the bot to answer. Used by the
// demo server and by tests/scenarios/flows.test.ts.

import {
	ALL_PERMISSIONS,
	Perm,
	snowflake,
	type FakeChannel,
	type FakeDiscord,
	type FakeGuild,
	type FakeMessage,
	type FakeRole,
	type FakeUser,
} from "../../tests/harness/fake-discord.ts";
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
	type Component,
	type Names,
	type ViewMessage,
} from "./view.ts";
import { buildSlashOptions, OPTION, type SlashCommandDef } from "./slash.ts";

/** The world when a flow doesn't set one: an owner, an admin and a member in #general. */
export const DEFAULT_WORLD: World = {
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

/** What a slash option of this type (user, channel, role, mentionable) names. */
export function optionKind(type: number): EntityKind {
	return type === OPTION.CHANNEL
		? "channel"
		: type === OPTION.ROLE
			? "role"
			: type === OPTION.MENTIONABLE
				? "mentionable"
				: "user";
}

/** What a select of this component type chooses (5 user, 6 role, 7 mentionable, 8 channel). */
function selectKind(type: number): EntityKind {
	return type === COMPONENT.CHANNEL_SELECT
		? "channel"
		: type === COMPONENT.ROLE_SELECT
			? "role"
			: type === COMPONENT.MENTIONABLE_SELECT
				? "mentionable"
				: "user";
}

export type StepResult = {
	step: Step;
	text: string;
	ok: boolean;
	error?: string;
	/** the bot was still busy when the wait gave up */
	timedOut?: boolean;
	/** an optional step that found nothing to act on */
	skipped?: boolean;
	ms: number;
};

/** A click, select, react or menu found no message with what it needs. */
class NothingToActOn extends Error {}

export type WaitOptions = {
	/** how long the bot must be quiet (no REST calls, none in flight) to count as done */
	quietMs?: number;
	/** how long to wait for a first call before deciding the bot won't answer */
	firstMs?: number;
	/** give up after this long */
	maxMs?: number;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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

/**
 * Wait until the bot has answered what happened after `after` (a mark()) and gone quiet.
 * The defaults grow with the fake's latency.
 */
export async function waitForBot(
	discord: FakeDiscord,
	after: number,
	opts: WaitOptions = {},
): Promise<{ timedOut: boolean }> {
	const lat = discord.latency.restMs + discord.latency.gatewayMs;
	const quietMs = opts.quietMs ?? 250 + 2 * lat;
	const firstMs = opts.firstMs ?? 1000 + 2 * lat;
	const maxMs = opts.maxMs ?? 15_000;
	const start = Date.now();
	let last = start;
	let count = discord.calls.length;
	let answered = false;
	for (;;) {
		await sleep(20);
		const now = Date.now();
		if (discord.calls.length !== count || discord.inflight > 0) {
			count = discord.calls.length;
			last = now;
			answered = true;
		}
		answered ||= discord.calls.length > after;
		if (answered ? now - last >= quietMs : now - start >= firstMs)
			return { timedOut: false };
		if (now - start >= maxMs) return { timedOut: true };
	}
}

/** A modal the bot opened for a user, until they submit it. */
type OpenModal = {
	data: { custom_id: string; title: string; components: Component[] };
	channel: FakeChannel;
	message?: FakeMessage;
};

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
	readonly formDrafts = new Map<
		string,
		Record<string, string | boolean | string[]>
	>();
	/** the user and channel of the last step (the defaults for the next) */
	current = { as: "", in: "" };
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
		const users = w.users ?? DEFAULT_WORLD.users!;
		const ownerSpec = users.find((u) => u.owner) ?? users[0];
		if (!ownerSpec) throw new Error("world: no users");
		const owner = d.makeUser(ownerSpec.name);
		this.guild = d.createGuild({
			name: w.guild ?? "Demo server",
			owner,
			botPermissions:
				w.botPermissions === undefined || w.botPermissions === "all"
					? ALL_PERMISSIONS & ~Perm.Administrator
					: permissions(w.botPermissions, "botPermissions"),
		});
		const g = this.guild;
		for (const r of w.roles ?? DEFAULT_WORLD.roles!) {
			const role = g.addRole(
				r.name,
				permissions(r.permissions, `role ${r.name}`),
			);
			if (r.mentionable) g.setRoleMentionable(role, true);
			this.roles.set(r.name, role);
		}
		if (w.botRoleOnTop) {
			const bot = g.roles.find((r) => r.name === "inter·punct");
			if (bot)
				bot.position = Math.max(...g.roles.map((r) => r.position)) + 1;
		}
		for (const u of users) {
			const user = u === ownerSpec ? owner : d.makeUser(u.name);
			this.users.set(u.name, user);
			g.addMember(
				user,
				(u.roles ?? []).map((name) => this.role(name)),
			);
		}
		const channels = w.channels ?? DEFAULT_WORLD.channels!;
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

	/** Adds a world channel (after delivery, a channel someone made: CHANNEL_CREATE). */
	private addChannel(c: WorldChannel): FakeChannel {
		return this.guild.addChannel(c.name, {
			type: c.type === "category" ? 4 : c.type === "announcement" ? 5 : 0,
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
				id: this.guild.roles.find((r) => r.name === "inter·punct")!.id,
				type: 0,
			};
		if (this.roles.has(name)) return { id: this.role(name).id, type: 0 };
		return { id: this.user(name).id, type: 1 };
	}

	/** The channel called `name` (templates expanded; `*` matches anything), newest first. */
	channel(name: string): FakeChannel {
		const want = this.expand(name);
		const re = new RegExp(
			"^" +
				want
					.split("*")
					.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
					.join(".*") +
				"$",
		);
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
			/\{([#@]?)([^{}]+?)(\.id)?\}|\{:(\w+):\}/g,
			(all, sigil: string, name: string, id: string, emoji: string) => {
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
		const names: Names = {};
		for (const [id, n] of this.discord.names) {
			const [kind = "", ...rest] = n.split(":");
			const name = rest.join(":");
			names[id] = {
				kind: kind === "thread" || kind === "dm" ? "channel" : kind,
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
			return n?.startsWith("user:") ? n.slice(5) : fallback;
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
			m.type === 19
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
			attachments: m.attachments as ViewMessage["attachments"],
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
		channel: FakeChannel,
		user: FakeUser,
		ref: MessageRef | undefined,
		has: (v: ViewMessage) => boolean,
		what: string,
	): FakeMessage {
		const names = this.names();
		const list = this.messagesFor(channel, user)
			.reverse()
			.filter((m) => {
				const v = this.view(m);
				if (ref?.from === "bot" && !v.author.bot) return false;
				if (
					ref?.from &&
					ref.from !== "bot" &&
					v.author.name !== ref.from
				)
					return false;
				if (
					ref?.contains &&
					!messageTranscript(v, names).includes(
						this.expand(ref.contains),
					)
				)
					return false;
				return true;
			});
		const m =
			ref?.last !== undefined
				? list[ref.last - 1]
				: list.find((x) => has(this.view(x)));
		if (!m || !has(this.view(m)))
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

	private async runStep(step: Step): Promise<{ timedOut?: boolean }> {
		const d = this.discord;
		const kind = stepKind(step);
		const as = step.as ?? this.current.as;
		const where = step.in ?? this.current.in;
		const user = this.user(as);
		this.current = { as, in: where };
		const s = step as StepFields;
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
		if (kind === "enter") {
			const typed = this.chatDrafts.get(as);
			if (!typed)
				throw new Error(
					`${as} has typed nothing to send (a send or slash step with "draft": true first)`,
				);
			this.chatDrafts.delete(as);
			return this.runStep({ ...typed.step, as, in: typed.in });
		}
		if (s.draft && (kind === "send" || kind === "slash")) {
			// what Enter would send must be sendable: a slash command's options are checked now
			if (kind === "slash") this.slashOptions(s.slash, s.options);
			const { draft: _draft, ...rest } = s;
			this.chatDrafts.set(as, { step: rest, in: where });
			return {};
		}
		if (s.draft && kind === "submit") {
			if (!this.modals.has(as))
				throw new NothingToActOn(`no form is open for ${as}`);
			this.formDrafts.set(
				as,
				Object.assign(
					Object.create(null) as Record<
						string,
						string | boolean | string[]
					>,
					this.formDrafts.get(as),
					s.submit,
				),
			);
			return {};
		}
		const mark = d.mark();
		let interaction: { id: string } | undefined;
		let source: FakeMessage | undefined;
		switch (kind) {
			case "send":
				d.userSends(
					channel,
					user,
					this.expand(s.send),
					s.picture ? { attachments: [picture(s.picture)] } : {},
				);
				break;
			case "slash": {
				const { name, options } = this.slashOptions(s.slash, s.options);
				interaction = d.slashCommand(channel, user, name, options);
				break;
			}
			case "click": {
				const button = (v: ViewMessage) =>
					typeof s.click === "number"
						? allComponents(v.components).filter(
								(c) => c.type === COMPONENT.BUTTON,
							)[s.click - 1]
						: findButton(v, s.click);
				source = this.pick(
					channel,
					user,
					s.on,
					(v) => !!button(v),
					`a button "${s.click}"`,
				);
				const b = button(this.view(source))!;
				if (b.url) throw new Error(`[${s.click}] is a link (${b.url})`);
				if (b.disabled) throw new Error(`[${s.click}] is disabled`);
				interaction = d.clickButton(source, user, b.custom_id!);
				break;
			}
			case "select": {
				source = this.pick(
					channel,
					user,
					s.on,
					(v) => !!findSelect(v, s.placeholder),
					"a select menu",
				);
				const sel = findSelect(this.view(source), s.placeholder)!;
				const { values, resolved } = this.selectValues(sel, s.select);
				interaction = d.chooseInSelect(
					source,
					user,
					sel.custom_id!,
					values,
					resolved,
				);
				break;
			}
			case "submit": {
				const modal = this.modals.get(as);
				if (!modal)
					throw new NothingToActOn(`no form is open for ${as}`);
				this.modals.delete(as);
				// what a draft step filled in, then this step's own answers
				const answers = Object.assign(
					Object.create(null) as Record<
						string,
						string | boolean | string[]
					>,
					this.formDrafts.get(as),
					s.submit,
				);
				this.formDrafts.delete(as);
				// Discord sends what selects chose and the uploaded files in `resolved`
				const attachments: Record<string, unknown> = {};
				const chosen: { type: number; value: string }[] = [];
				const components = modalAnswers(
					modal.data.components,
					answers,
					{
						attach: (filename) => {
							const id = snowflake();
							const url = `https://cdn.discordapp.com/ephemeral-attachments/${channel.id}/${id}/${filename}`;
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
							chosen.push({
								type: this.optionType(id),
								value: id,
							});
							return id;
						},
					},
				);
				const resolved = {
					...((d.resolvedFor(this.guild, chosen) as object) ?? {}),
					...(Object.keys(attachments).length ? { attachments } : {}),
				};
				interaction = d.interact(
					5,
					modal.channel,
					user,
					{
						custom_id: modal.data.custom_id,
						components,
						...(Object.keys(resolved).length ? { resolved } : {}),
					},
					modal.message ? { message: modal.message } : {},
				);
				source = modal.message;
				break;
			}
			case "react": {
				// Discord has no reactions on ephemeral messages
				const msg = this.pick(
					channel,
					user,
					s.on,
					(v) => !v.ephemeralFor,
					"a message that isn't ephemeral",
				);
				const custom = /^:(\w+):$/.exec(s.react);
				const emoji = custom ? this.emojis.get(custom[1]!) : undefined;
				if (custom && !emoji)
					throw new Error(`no custom emoji ${s.react} in the world`);
				d.userReacts(msg, user, emoji ?? s.react);
				break;
			}
			case "menu": {
				// nor message commands
				const msg = this.pick(
					channel,
					user,
					s.on,
					(v) => !v.ephemeralFor,
					"a message that isn't ephemeral",
				);
				this.command(s.menu, 3);
				interaction = d.messageCommand(msg, user, s.menu);
				break;
			}
			case "join": {
				if (this.users.has(s.join))
					throw new Error(`there is already a user "${s.join}"`);
				const joined = d.makeUser(s.join);
				this.users.set(s.join, joined);
				this.guild.addMember(joined);
				break;
			}
			case "leave":
				d.memberLeaves(this.guild, this.user(s.leave));
				break;
			case "createChannel": {
				const c = s.createChannel;
				if (this.guild.channels.some((x) => x.name === c.name))
					throw new Error(`there is already a channel "${c.name}"`);
				this.addChannel(c);
				break;
			}
			case "editPermissions": {
				const { channel: name, overwrites } = s.editPermissions;
				this.guild.setOverwrites(
					this.channel(name),
					this.overwrites(overwrites, `#${name}`),
				);
				break;
			}
		}
		if (step.wait === false) return {};
		const waited = await waitForBot(d, mark, this.wait);
		if (interaction) {
			// a modal (callback type 9) the bot opened for this interaction
			const responses = (d.interactionResponses.get(interaction.id) ??
				[]) as {
				kind: string;
				type?: number;
				data: OpenModal["data"];
			}[];
			const opened = responses.find(
				(r) => r.kind === "callback" && r.type === 9,
			);
			if (opened) this.formDrafts.delete(as);
			if (opened)
				this.modals.set(as, {
					data: opened.data,
					channel,
					...(source ? { message: source } : {}),
				});
		}
		return waited.timedOut ? { timedOut: true } : {};
	}

	/** A slash step's command name and the options Discord sends ("ticket set" → ticket, [set]). */
	private slashOptions(
		slash: string,
		options: Record<string, string | number | boolean> = {},
	) {
		const [name = "", ...path] = slash.replace(/^\//, "").split(/\s+/);
		const cmd = this.command(name, 1);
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
	drafts(): Record<
		string,
		{ chat?: Step; in?: string; form?: Record<string, unknown> }
	> {
		const out = Object.create(null) as Record<
			string,
			{ chat?: Step; in?: string; form?: Record<string, unknown> }
		>;
		for (const [u, d] of this.chatDrafts)
			out[u] = { chat: d.step, in: d.in };
		for (const [u, f] of this.formDrafts) out[u] = { ...out[u], form: f };
		return out;
	}

	/** A registered application command (type 1 slash, 3 message). */
	command(name: string, type: number): SlashCommandDef {
		const commands = [
			...this.discord.registeredCommands.values(),
		] as SlashCommandDef[];
		const cmd = commands.find(
			(c) => c.name === name && (c.type ?? 1) === type,
		);
		if (!cmd)
			throw new Error(
				`the bot registered no ${type === 3 ? "message command" : "slash command"} "${name}"`,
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
		return this.discord.channels.has(id)
			? OPTION.CHANNEL
			: this.guild.roles.some((r) => r.id === id)
				? OPTION.ROLE
				: OPTION.USER;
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
			for (const c of [want.contains ?? []].flat())
				if (!text.includes(this.expand(c)))
					fail(`it doesn't contain "${this.expand(c)}"`);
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
 * What Discord sends back for a modal's components: each text input, select, radio
 * group, checkbox (group) and upload with its answer (`answers` keyed by the field's
 * label or custom_id); fields not answered keep their prefilled value.
 */
export function modalAnswers(
	components: Component[],
	answers: Record<string, string | boolean | string[]>,
	hooks: {
		/** an upload field's file: returns the attachment's id */
		attach?: (filename: string) => string;
		/** a user's, role's or channel's name in an entity select: returns its id */
		entity?: (type: number, name: string) => string;
	} = {},
): unknown[] {
	const attach = hooks.attach ?? ((f: string) => f);
	const entity = hooks.entity ?? ((_t: number, n: string) => n);
	const used = new Set<string>();
	const answer = (input: Component, label: string | undefined) => {
		const key = [label, input.custom_id].find(
			(k) => k !== undefined && Object.hasOwn(answers, k),
		);
		if (key === undefined) return undefined;
		used.add(key);
		// eslint-disable-next-line local/no-proto-key-lookup -- an own key (Object.hasOwn above)
		return answers[key];
	};
	const missing: string[] = [];
	const field = (input: Component, label: string | undefined) => {
		const out = fieldValue(input, label);
		// Discord's client doesn't submit a form with a required field empty
		const v = out as { value?: unknown; values?: unknown[] };
		const empty =
			"values" in v
				? v.values!.length === 0
				: v.value === "" || v.value == null;
		if (
			empty &&
			input.required !== false &&
			input.type !== COMPONENT.CHECKBOX &&
			input.type !== COMPONENT.TEXT_DISPLAY
		)
			missing.push(label ?? input.custom_id ?? "?");
		return out;
	};
	const fieldValue = (input: Component, label: string | undefined) => {
		const a = answer(input, label);
		const base = { type: input.type, custom_id: input.custom_id };
		switch (input.type) {
			case COMPONENT.TEXT_INPUT:
				return { ...base, value: String(a ?? input.value ?? "") };
			case COMPONENT.CHECKBOX:
				return {
					...base,
					value:
						a === undefined
							? !!input.value
							: a === true || a === "true",
				};
			case COMPONENT.FILE_UPLOAD: {
				const files = a === undefined ? [] : [a].flat().map(String);
				return { ...base, values: files.map(attach) };
			}
			case COMPONENT.RADIO_GROUP: {
				const o = (input.options ?? []).find(
					(x) => x.label === a || x.value === a,
				);
				return { ...base, value: o?.value ?? null };
			}
			default: {
				// not answered: an entity select keeps its defaults, as in Discord
				if (a === undefined && input.default_values)
					return {
						...base,
						values: input.default_values.map((v) => v.id),
					};
				const chosen = a === undefined ? [] : [a].flat().map(String);
				const values = input.options
					? chosen.map(
							(c) =>
								input.options!.find(
									(x) => x.label === c || x.value === c,
								)?.value ?? c,
						)
					: chosen.map((c) => entity(input.type, c));
				return { ...base, values };
			}
		}
	};
	const out = components.flatMap((c, i): unknown[] => {
		if (c.type === COMPONENT.ROW)
			return [
				{
					type: 1,
					components: (c.components ?? []).map((x) =>
						field(x, x.label),
					),
				},
			];
		if (c.type === COMPONENT.LABEL && c.component)
			return [
				{
					type: 18,
					id: i * 2 + 1,
					component: {
						id: i * 2 + 2,
						...field(c.component, c.label),
					},
				},
			];
		return [];
	});
	const unknown = Object.keys(answers).filter((k) => !used.has(k));
	if (unknown.length) {
		const fields = components.flatMap((c) =>
			c.type === COMPONENT.LABEL
				? [c.label]
				: (c.components ?? []).map((x) => x.label ?? x.custom_id),
		);
		throw new Error(
			`the form has no field ${unknown.join(", ")} (it has ${fields.join(", ")})`,
		);
	}
	if (missing.length)
		throw new Error(
			`${missing.map((m) => `"${m}"`).join(", ")} required: Discord won't submit the form without ${missing.length === 1 ? "it" : "them"}`,
		);
	return out;
}

/** Run a whole flow in a new guild; stops at the first failed step. */
/** Plays `flow`'s path for `role` (a story's before or after; plain flows: all steps). */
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
	if (results.every((r) => r.ok))
		for (const step of stepsFor(flow, role)) {
			const r = await session.run(step);
			results.push(r);
			if (!r.ok) break;
		}
	return { session, results, failed: results.find((r) => !r.ok) };
}
