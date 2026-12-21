// Interactions: a user runs a slash, message or autocomplete command, presses a button,
// chooses in a select or submits a modal, as Discord sends them (INTERACTION_CREATE), and
// the bot's reply to one as the message its user sees. The responses themselves are
// recorded on the FakeDiscord by the interaction routes (routes/interactions.ts).

import type { FakeDiscord } from "../fake-discord.ts";
import {
	ALL_PERMISSIONS,
	channelToApi,
	memberToApi,
	roleToApi,
	snowflake,
	type FakeChannel,
	type FakeGuild,
	type FakeMessage,
	type FakeUser,
} from "./world.ts";
import { EPHEMERAL, LOADING, type SentJson } from "./protocol.ts";
import {
	ApplicationCommandOptionType as Option,
	ApplicationCommandType,
	ComponentType,
	InteractionResponseType,
	InteractionType,
	MessageFlags,
} from "discord-api-types/v10";
import { allComponents, type Component } from "../flow/view.ts";

export class Interactions {
	constructor(private readonly fake: FakeDiscord) {}

	/**
	 * The message as a user's client shows it now: press its buttons later (clickButton,
	 * chooseInSelect) to press them as they were, after the bot has changed the message, the
	 * way someone does whose client hadn't caught up.
	 */
	olderRender(message: FakeMessage): FakeMessage {
		const copy = structuredClone(message);
		this.renders.set(copy, message.id);
		return copy;
	}
	/** olderRender copies → the id of the message they show */
	private readonly renders = new WeakMap<FakeMessage, string>();
	/** The stored message a message (or an older render of it) is. */
	private stored(message: FakeMessage): FakeMessage {
		const id = this.renders.get(message);
		return id === undefined
			? message
			: (this.fake.messages.get(id) ?? message);
	}

	/** Who sent each interaction, where, and the command's name (for interaction replies). */
	private readonly interactionSources = new Map<
		string,
		{ channel: FakeChannel; user: FakeUser; type: number; name?: string }
	>();

	private memberPayload(
		guild: FakeGuild,
		user: FakeUser,
		channel?: FakeChannel,
	) {
		const m = guild.members.get(user.id);
		if (!m) throw new Error("user is not a member of the guild");
		return {
			...memberToApi(m),
			permissions: guild.permissionsFor(user.id, channel).toString(),
		};
	}

	/** The guild an interaction came from (none: one the fake didn't send). */
	guildOf(interactionId: string): string | undefined {
		return this.interactionSources.get(interactionId)?.channel.guild_id;
	}

	interactionBase(
		type: InteractionType,
		channel: FakeChannel,
		user: FakeUser,
	) {
		const guild = this.fake.guilds.get(channel.guild_id);
		const id = snowflake();
		const token = "itoken-" + id;
		this.fake.interactionResponses.set(id, []);
		this.fake.interactionCreatedAt.set(id, Date.now());
		this.interactionSources.set(id, { channel, user, type });
		// a DM with the bot (a DM message's buttons): the user, no guild or member
		if (!guild)
			return {
				id,
				token,
				type,
				version: 1,
				application_id: this.fake.applicationId,
				channel_id: channel.id,
				channel: channelToApi(channel),
				user,
				app_permissions: ALL_PERMISSIONS.toString(),
				locale: "en-US",
				entitlements: [],
				authorizing_integration_owners: {},
				context: 1,
			};
		return {
			id,
			token,
			type,
			version: 1,
			application_id: this.fake.applicationId,
			guild_id: guild.id,
			channel_id: channel.id,
			channel: channelToApi(channel),
			member: this.memberPayload(guild, user, channel),
			app_permissions: guild
				.permissionsFor(this.fake.botUser.id, channel)
				.toString(),
			locale: "en-US",
			guild_locale: "en-US",
			entitlements: [],
			authorizing_integration_owners: {},
			context: 0,
		};
	}

	/**
	 * A user runs a slash command. `options` is the raw option tree, e.g.
	 * `[{ type: 1, name: "list", options: [] }]` for a subcommand.
	 */
	slashCommand(
		channel: FakeChannel,
		user: FakeUser,
		name: string,
		options: unknown[] = [],
		resolved?: unknown,
	) {
		const cmd = [...this.fake.registeredCommands.values()].find(
			(c) =>
				c.name === name &&
				(c.type ?? ApplicationCommandType.ChatInput) ===
					ApplicationCommandType.ChatInput,
		);
		resolved ??= this.resolvedFor(
			this.fake.guilds.get(channel.guild_id)!,
			options,
		);
		const interaction = {
			...this.interactionBase(
				InteractionType.ApplicationCommand,
				channel,
				user,
			),
			data: {
				id: cmd?.id ?? snowflake(),
				name,
				type: ApplicationCommandType.ChatInput,
				options,
				...(resolved ? { resolved } : {}),
			},
		};
		this.interactionSources.get(interaction.id)!.name = name;
		this.fake.dispatch("INTERACTION_CREATE", interaction);
		return interaction;
	}

	/**
	 * What Discord sends as `data.resolved` for the user, channel and role options in an
	 * option tree; undefined if there are none.
	 */
	resolvedFor(guild: FakeGuild, options: unknown[]) {
		const users: Record<string, unknown> = {};
		const members: Record<string, unknown> = {};
		const channels: Record<string, unknown> = {};
		const roles: Record<string, unknown> = {};
		let found = false;
		const walk = (opts: unknown[]) => {
			for (const o of opts as {
				type: Option;
				value?: unknown;
				options?: unknown[];
			}[]) {
				if (o.options) walk(o.options);
				const id = String(o.value);
				if (o.type === Option.User) {
					const m = guild.members.get(id);
					if (!m) continue;
					users[id] = m.user;
					const { user: _u, ...member } = memberToApi(m);
					members[id] = member;
				} else if (o.type === Option.Channel) {
					const c = this.fake.channels.get(id);
					if (!c) continue;
					channels[id] = {
						id: c.id,
						type: c.type,
						name: c.name,
						permissions: ALL_PERMISSIONS.toString(),
					};
				} else if (o.type === Option.Role) {
					const r = guild.roles.find((x) => x.id === id);
					if (!r) continue;
					roles[id] = roleToApi(r);
				} else continue;
				found = true;
			}
		};
		walk(options);
		if (!found) return undefined;
		// like Discord: only the kinds that occur
		return Object.fromEntries(
			Object.entries({ users, members, channels, roles }).filter(
				([, v]) => Object.keys(v).length > 0,
			),
		);
	}

	/** A user right-clicks `message` and picks the message command `name` (Apps → name). */
	messageCommand(message: FakeMessage, user: FakeUser, name: string) {
		const cmd = [...this.fake.registeredCommands.values()].find(
			(c) => c.name === name && c.type === ApplicationCommandType.Message,
		);
		const channel = this.fake.channels.get(message.channel_id)!;
		const interaction = {
			...this.interactionBase(
				InteractionType.ApplicationCommand,
				channel,
				user,
			),
			data: {
				id: cmd?.id ?? snowflake(),
				name,
				type: ApplicationCommandType.Message,
				target_id: message.id,
				resolved: {
					messages: {
						[message.id]: this.fake.messageToApi(message, false),
					},
				},
			},
		};
		this.interactionSources.get(interaction.id)!.name = name;
		this.fake.dispatch("INTERACTION_CREATE", interaction);
		return interaction;
	}

	/**
	 * A user right-clicks the member `target` (in the member list, or on their name in
	 * `channel`) and picks the user command `name` (Apps → name).
	 */
	userCommand(
		channel: FakeChannel,
		target: FakeUser,
		user: FakeUser,
		name: string,
	) {
		const cmd = [...this.fake.registeredCommands.values()].find(
			(c) => c.name === name && c.type === ApplicationCommandType.User,
		);
		const guild = this.fake.guilds.get(channel.guild_id);
		const member = guild?.members.get(target.id);
		const interaction = {
			...this.interactionBase(
				InteractionType.ApplicationCommand,
				channel,
				user,
			),
			data: {
				id: cmd?.id ?? snowflake(),
				name,
				type: ApplicationCommandType.User,
				target_id: target.id,
				resolved: {
					users: { [target.id]: target },
					...(member && {
						members: {
							[target.id]: (({ user: _u, ...m }) => m)(
								memberToApi(member),
							),
						},
					}),
				},
			},
		};
		this.interactionSources.get(interaction.id)!.name = name;
		this.fake.dispatch("INTERACTION_CREATE", interaction);
		return interaction;
	}

	/**
	 * Discord only sends a component interaction for a custom_id that is on the message, so
	 * a test that aims at any other id is wrong: it throws.
	 */
	private requireComponent(message: FakeMessage, customId: string): void {
		const ids = allComponents(message.components as Component[]).flatMap(
			(c) => (c.custom_id !== undefined ? [c.custom_id] : []),
		);
		if (!ids.includes(customId))
			throw new Error(
				`fake-discord: no component with custom_id ${JSON.stringify(customId)} on message ${message.id} (it has ${JSON.stringify(ids)}); Discord wouldn't send this interaction`,
			);
	}

	/**
	 * A user clicks a button on `message`, or chooses an item of an overflow menu (both send
	 * their custom_id; component_type says which).
	 */
	clickButton(shown: FakeMessage, user: FakeUser, customId: string) {
		this.requireComponent(shown, customId);
		const message = this.stored(shown);
		const pressed = allComponents(shown.components as Component[]).find(
			(c) => c.custom_id === customId,
		);
		return this.interact(
			InteractionType.MessageComponent,
			this.fake.channels.get(message.channel_id)!,
			user,
			{
				custom_id: customId,
				component_type:
					pressed?.type === ComponentType.MenuActionItem
						? ComponentType.MenuActionItem
						: ComponentType.Button,
			},
			{ message },
		);
	}

	/**
	 * Wait for a response to an interaction (callback, or edit of the original): the
	 * `nth`, first by default. Checked again after each REST call the fake answers, since a
	 * response is recorded by the call that makes it.
	 */
	waitForInteractionResponse(
		interaction: { id: string },
		opts: { timeout?: number; nth?: number } = {},
	): Promise<SentJson> {
		const nth = opts.nth ?? 0;
		const responses = () =>
			this.fake.interactionResponses.get(interaction.id) ?? [];
		const ready = responses()[nth];
		if (ready) return Promise.resolve(ready);
		const timeout = opts.timeout ?? 10_000;
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => {
				this.fake.off("call", onCall);
				reject(
					new Error(
						`no interaction response #${nth} for ${interaction.id} (got ${responses().length})`,
					),
				);
			}, timeout);
			const onCall = () => {
				const r = responses()[nth];
				if (!r) return;
				clearTimeout(timer);
				this.fake.off("call", onCall);
				resolve(r);
			};
			this.fake.on("call", onCall);
		});
	}

	/**
	 * Any interaction, with `data` as Discord sends it (a modal of any components, a
	 * user command, …): built, its message noted, dispatched. `message`: the message a
	 * component or modal was used on. The button, select and modal makers go through it.
	 */
	interact(
		type: InteractionType,
		channel: FakeChannel,
		user: FakeUser,
		data: Record<string, unknown>,
		opts: { message?: FakeMessage; name?: string } = {},
	) {
		const interaction = {
			...this.interactionBase(type, channel, user),
			...(opts.message
				? { message: this.fake.messageToApi(opts.message, false) }
				: {}),
			data,
		};
		if (opts.message)
			this.fake.interactionMessages.set(interaction.id, opts.message);
		if (opts.name)
			this.interactionSources.get(interaction.id)!.name = opts.name;
		this.fake.dispatch("INTERACTION_CREATE", interaction);
		return interaction;
	}

	/**
	 * A user chooses `values` in a select menu on `message` (component_type: the select's
	 * type, found on the message; resolved: what Discord sends with entity selects).
	 */
	chooseInSelect(
		shown: FakeMessage,
		user: FakeUser,
		customId: string,
		values: string[],
		resolved?: unknown,
	) {
		const message = this.stored(shown);
		const channel = this.fake.channels.get(message.channel_id)!;
		this.requireComponent(shown, customId);
		const select = allComponents(shown.components as Component[]).find(
			(c) => c.custom_id === customId,
		);
		return this.interact(
			InteractionType.MessageComponent,
			channel,
			user,
			{
				custom_id: customId,
				component_type: select?.type ?? ComponentType.StringSelect,
				values,
				...(resolved ? { resolved } : {}),
			},
			{ message },
		);
	}

	/**
	 * A user submits a modal of labels: `fields` maps each label's custom_id to what Discord
	 * sends for its component (type plus value or values).
	 */
	submitLabelledModal(
		channel: FakeChannel,
		user: FakeUser,
		customId: string,
		fields: {
			[key: string]: { type: number; value?: unknown; values?: string[] };
		},
		opts: { message?: FakeMessage; resolved?: unknown } = {},
	) {
		return this.interact(
			InteractionType.ModalSubmit,
			channel,
			user,
			{
				custom_id: customId,
				components: Object.entries(fields).map(([key, c], i) => ({
					type: ComponentType.Label,
					id: i * 2 + 1,
					component: { ...c, id: i * 2 + 2, custom_id: key },
				})),
				...(opts.resolved ? { resolved: opts.resolved } : {}),
			},
			{ message: opts.message },
		);
	}

	/**
	 * A user submits a modal of text inputs in action rows (custom_id "value", or for an
	 * array "value", "part2", "part3", …), optionally opened from a button on `message`.
	 */
	submitModal(
		channel: FakeChannel,
		user: FakeUser,
		customId: string,
		value: string | string[],
		message?: FakeMessage,
	) {
		const values = typeof value === "string" ? [value] : value;
		return this.interact(
			InteractionType.ModalSubmit,
			channel,
			user,
			{
				custom_id: customId,
				components: values.map((v, i) => ({
					type: ComponentType.ActionRow,
					components: [
						{
							type: ComponentType.TextInput,
							custom_id: i === 0 ? "value" : "part" + (i + 1),
							value: v,
						},
					],
				})),
			},
			{ message },
		);
	}

	/**
	 * A user types in an autocompleted option of a slash command. `options` as for
	 * slashCommand(), the option being typed with `focused: true`.
	 */
	autocomplete(
		channel: FakeChannel,
		user: FakeUser,
		name: string,
		options: unknown[],
	) {
		const interaction = {
			...this.interactionBase(
				InteractionType.ApplicationCommandAutocomplete,
				channel,
				user,
			),
			data: {
				id: snowflake(),
				name,
				type: ApplicationCommandType.ChatInput,
				options,
			},
		};
		this.fake.dispatch("INTERACTION_CREATE", interaction);
		return interaction;
	}

	/**
	 * The reply to an interaction as the message its user sees, ephemeral or not, to press
	 * its buttons. Stored already with storeInteractionReplies; otherwise made from the
	 * reply (the first response with a message, or the @original edit after a deferral),
	 * without a gateway event.
	 */
	replyMessage(interaction: { id: string }): FakeMessage {
		const stored = this.fake.replyMessages.get(interaction.id);
		if (stored) return stored;
		const responses =
			this.fake.interactionResponses.get(interaction.id) ?? [];
		const reply =
			responses.find((r) => r.kind === "edit_original") ??
			responses.find(
				(r) =>
					r.kind === "callback" &&
					r.type === InteractionResponseType.ChannelMessageWithSource,
			);
		if (!reply)
			throw new Error(
				`fake-discord: interaction ${interaction.id} has no reply message yet`,
			);
		const msg = this.storeReply(interaction.id, reply.data, {
			announce: false,
		});
		if (!msg) throw new Error("fake-discord: unknown interaction");
		this.fake.replyMessages.set(interaction.id, msg);
		return msg;
	}

	/** The channel the interaction came from. */
	channelIdOf(interactionId: string): string | undefined {
		return this.interactionSources.get(interactionId)?.channel.id;
	}

	/**
	 * Stores an interaction's reply as a message in its channel, as Discord does.
	 * `loading`: the "thinking…" message of a deferral. `announce: false`: no MESSAGE_CREATE
	 * (a reply the test reads, not one the bot sees arrive).
	 */
	storeReply(
		interactionId: string,
		data: SentJson,
		{
			loading = false,
			announce = true,
		}: { loading?: boolean; announce?: boolean } = {},
	) {
		const source = this.interactionSources.get(interactionId);
		if (!source) return undefined;
		const interacted = this.fake.interactionMessages.get(interactionId);
		const original = this.fake.replyMessages.get(interactionId);
		const flags =
			(data?.flags ?? 0) &
			(EPHEMERAL |
				MessageFlags.IsComponentsV2 |
				MessageFlags.SuppressNotifications |
				MessageFlags.SuppressEmbeds);
		const msg = this.fake.createMessage(
			source.channel,
			this.fake.botUser,
			data?.content ?? "",
			{
				embeds: data?.embeds ?? [],
				components: data?.components ?? [],
				attachments: this.fake.uploads(
					source.channel.id,
					data?._files ?? [],
				),
				flags: flags | (loading ? LOADING : 0),
				// Discord's MessageInteractionMetadata: installed in the guild ("0"), the
				// message a component was on, the reply a followup follows
				interaction_metadata: {
					id: interactionId,
					type: source.type,
					user: source.user,
					authorizing_integration_owners: {
						"0": source.channel.guild_id,
					},
					...(source.name ? { name: source.name } : {}),
					...(interacted
						? { interacted_message_id: interacted.id }
						: {}),
					...(original
						? { original_response_message_id: original.id }
						: {}),
				},
				...(data?.poll ? { poll: data.poll } : {}),
			},
		);
		if (data?.allowed_mentions)
			this.fake.allowedMentions.set(msg.id, data.allowed_mentions);
		if (flags & EPHEMERAL)
			this.fake.ephemeralFor.set(msg.id, source.user.id);
		else if (announce)
			this.fake.dispatchSoon(
				"MESSAGE_CREATE",
				this.fake.messageCreateEvent(msg),
			);
		return msg;
	}
}
