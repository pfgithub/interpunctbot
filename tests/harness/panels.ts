// Driving the bot's panels (components v2 messages with buttons and menus) from a test.
// panelSession/play/lastMessage play the demo's flow steps (demo/flow) on a guild the test
// built itself. Panel presses a posted panel's buttons, chooses in its selects and fills in
// the forms they open, waiting each time until the bot has gone quiet.

import { expect } from "vitest";
import type { Step } from "../../demo/flow/flow";
import { FlowSession, modalAnswers, waitForBot } from "../../demo/flow/runner";
import {
	allComponents,
	COMPONENT,
	findButton,
	findSelect,
	messageTranscript,
	type Component,
} from "../../demo/flow/view";
import type {
	FakeChannel,
	FakeDiscord,
	FakeGuild,
	FakeMessage,
	FakeUser,
} from "./fake-discord";

/**
 * A flow session on `guild` (already delivered): its members by username and its roles by
 * name, for steps like `{ as: "owner", in: "general", slash: "autodelete" }` and
 * `{ click: "Add a rule" }`. Interaction replies are stored as messages from now on, as
 * the demo does, so a step can act on an ephemeral panel.
 */
export function panelSession(
	discord: FakeDiscord,
	guild: FakeGuild,
): FlowSession {
	discord.storeInteractionReplies = true;
	const session = new FlowSession(discord);
	session.guild = guild;
	for (const m of guild.members.values())
		session.users.set(m.user.username, m.user);
	for (const r of guild.roles) session.roles.set(r.name, r);
	return session;
}

/** Plays the steps in order; fails the test at the first one that fails. */
export async function play(session: FlowSession, steps: Step[]): Promise<void> {
	for (const step of steps) {
		const r = await session.run(step);
		expect(r.ok ? undefined : `${r.text}: ${r.error}`).toBeUndefined();
	}
}

/** The newest message `user` sees in `channel`, as the demo's transcript writes it. */
export function lastMessage(
	session: FlowSession,
	channel: string,
	user: string,
): string {
	const m = session
		.messagesFor(session.channel(channel), session.user(user))
		.at(-1);
	if (!m) throw new Error(`no message in #${channel}`);
	return session.discord.redact(
		messageTranscript(session.view(m), session.names()),
	);
}

/** an entity select's type → the option type Discord resolves its values as */
const ENTITY_OPTION: Record<number, number> = {
	[COMPONENT.USER_SELECT]: 6,
	[COMPONENT.ROLE_SELECT]: 8,
	[COMPONENT.CHANNEL_SELECT]: 7,
};

export class Panel {
	/** the form the last press opened, until it's submitted */
	form?: { custom_id: string; components: Component[] };

	constructor(
		readonly discord: FakeDiscord,
		readonly message: FakeMessage,
		readonly user: FakeUser,
	) {}

	/** `user` sends `text` (a text command that opens a panel) in `channel`: the panel posted. */
	static async open(
		discord: FakeDiscord,
		channel: FakeChannel,
		user: FakeUser,
		text: string,
	): Promise<Panel> {
		const start = discord.mark();
		discord.userSends(channel, user, text);
		await discord.waitForBotMessage(channel, { after: start });
		return new Panel(discord, discord.botMessagesIn(channel).at(-1)!, user);
	}

	get components(): Component[] {
		return this.message.components as Component[];
	}

	/** Every text display of the panel, one per line. */
	get text(): string {
		return allComponents(this.components)
			.filter((c) => c.type === COMPONENT.TEXT_DISPLAY)
			.map((c) => c.content)
			.join("\n");
	}

	button(label: string): Component | undefined {
		return findButton({ components: this.components }, label);
	}

	select(placeholder: string): Component | undefined {
		return findSelect({ components: this.components }, placeholder);
	}

	/** Presses the button `label`; the interaction's responses once the bot is quiet. */
	async press(label: string, user: FakeUser = this.user): Promise<any[]> {
		const b = this.button(label);
		if (!b?.custom_id) throw new Error(`no button "${label}"`);
		const start = this.discord.mark();
		return this.settle(
			start,
			this.discord.clickButton(this.message, user, b.custom_id),
		);
	}

	/**
	 * Chooses `values` (option labels or values; ids in an entity select) in the select with
	 * this placeholder.
	 */
	async choose(
		placeholder: string,
		values: string[],
		user: FakeUser = this.user,
	): Promise<any[]> {
		const sel = this.select(placeholder);
		if (!sel?.custom_id) throw new Error(`no select "${placeholder}"`);
		const option = ENTITY_OPTION[sel.type];
		const chosen =
			sel.type === COMPONENT.STRING_SELECT
				? values.map((v) => {
						const o = (sel.options ?? []).find(
							(x) => x.label === v || x.value === v,
						);
						if (!o) throw new Error(`no option "${v}"`);
						return o.value;
					})
				: values;
		const resolved =
			option === undefined
				? undefined
				: this.discord.resolvedFor(
						this.discord.guilds.get(this.message.guild_id!)!,
						chosen.map((value) => ({ type: option, value })),
					);
		const start = this.discord.mark();
		return this.settle(
			start,
			this.discord.chooseInSelect(
				this.message,
				user,
				sel.custom_id,
				chosen,
				resolved,
			),
		);
	}

	/**
	 * Submits the form the last press opened, `answers` keyed by each field's label (ids
	 * for a channel, role or user select); fields not answered keep their prefilled value.
	 */
	async submit(
		answers: Record<string, string | string[]>,
		user: FakeUser = this.user,
	): Promise<any[]> {
		const form = this.form;
		if (!form) throw new Error("no form is open");
		this.form = undefined;
		const chosen: { type: number; value: string }[] = [];
		const components = modalAnswers(form.components, answers, {
			entity: (type, id) => {
				chosen.push({ type: ENTITY_OPTION[type] ?? 7, value: id });
				return id;
			},
		});
		const resolved = this.discord.resolvedFor(
			this.discord.guilds.get(this.message.guild_id!)!,
			chosen,
		);
		const start = this.discord.mark();
		return this.settle(
			start,
			this.discord.interact(
				5,
				this.discord.channels.get(this.message.channel_id)!,
				user,
				{
					custom_id: form.custom_id,
					components,
					...(resolved ? { resolved } : {}),
				},
				{ message: this.message },
			),
		);
	}

	private async settle(
		start: number,
		interaction: { id: string },
	): Promise<any[]> {
		await this.discord.waitForInteractionResponse(interaction);
		await waitForBot(this.discord, start);
		const responses =
			this.discord.interactionResponses.get(interaction.id) ?? [];
		const opened = responses.find(
			(r) => r.kind === "callback" && r.type === 9,
		);
		if (opened) this.form = opened.data;
		return responses;
	}
}

/**
 * What a message body (a REST send or edit, or an interaction response's data) says: its
 * content, then the text displays of a components v2 layout, one per line.
 */
export function bodyText(body: any): string {
	return [
		...(body?.content ? [body.content as string] : []),
		...allComponents((body?.components ?? []) as Component[])
			.filter((c) => c.type === COMPONENT.TEXT_DISPLAY)
			.map((c) => c.content ?? ""),
	].join("\n");
}

/** Like discord.waitForBotMessage, matching `match` against bodyText (layouts included). */
export function waitForBotText(
	discord: FakeDiscord,
	channel: FakeChannel,
	opts: { after?: number; timeout?: number; match?: RegExp } = {},
) {
	return discord.waitForCall(
		(c) =>
			c.route === "POST /channels/:channel_id/messages" &&
			c.params.channel_id === channel.id &&
			(!opts.match || opts.match.test(bodyText(c.body))),
		opts,
	);
}

/** Discord timestamps (`<t:1700000000:R>`) as `<t:…:R>`, for snapshots. */
export const untimed = (text: string) =>
	text.replace(/<t:-?\d+(:\w)?>/g, "<t:…$1>");
