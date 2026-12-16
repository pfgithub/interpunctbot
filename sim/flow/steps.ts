// What each step that acts sends Discord (a message, an interaction, a reaction, a member
// or channel change), and what an `expect` step checks.

import type { FakeChannel, FakeUser } from "../fake-discord.ts";
import type { Expectation, StepFields, StepKind, StepOf } from "./format.ts";
import {
	allComponents,
	buttonText,
	COMPONENT,
	findButton,
	findSelect,
	messageTranscript,
	plainText,
	type Names,
	type ViewMessage,
} from "./view.ts";
import { selectValues, slashOptions } from "./entities.ts";
import { COMMAND } from "./slash.ts";
import { addChannel, toOverwrites } from "./world.ts";
import { submit } from "./forms.ts";
import { MessageType } from "discord-api-types/v10";
import { pick, pickShared, type At, type Sent } from "./target.ts";
import type { FlowSession } from "./runner.ts";

/** The steps act on the whole session: its world, its forms and drafts, its names. */
type Session = FlowSession;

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

/** Sends Discord what the step does; returns the interaction it made, if any. */
export function act(
	session: Session,
	kind: StepKind,
	s: StepFields,
	at: At,
): Sent {
	const d = session.discord;
	switch (kind) {
		case "send": {
			// Discord's Reply on a message: its reference comes with the message
			const to = s.replyTo && pickShared(session, at, s.replyTo);
			d.userSends(at.channel, at.user, session.expand(s.send), {
				...(s.picture ? { attachments: [picture(s.picture)] } : {}),
				...(to
					? {
							type: MessageType.Reply,
							message_reference: {
								type: 0,
								message_id: to.id,
								channel_id: to.channel_id,
								guild_id: to.guild_id,
							},
						}
					: {}),
			});
			return {};
		}
		case "slash": {
			// string values are templates, as a sent message is ({:emoji:} for an emoji's id)
			const values = Object.fromEntries(
				Object.entries(s.options ?? {}).map(([k, v]) => [
					k,
					typeof v === "string" ? session.expand(v) : v,
				]),
			);
			const { name, options } = slashOptions(session, s.slash, values);
			return {
				interaction: d.slashCommand(at.channel, at.user, name, options),
			};
		}
		case "click":
			return click(session, s, at);
		case "select":
			return select(session, s, at);
		case "submit":
			return submit(session, s.submit, at);
		case "react":
			react(session, s, at);
			return {};
		case "menu": {
			// Discord has no message commands on ephemeral messages
			const msg = pickShared(session, at, s.on);
			session.command(s.menu, COMMAND.MESSAGE);
			return { interaction: d.messageCommand(msg, at.user, s.menu) };
		}
		case "join": {
			if (session.users.has(s.join))
				throw new Error(`there is already a user "${s.join}"`);
			const joined = d.createUser(s.join);
			session.users.set(s.join, joined);
			session.guild.addMember(joined);
			return {};
		}
		case "leave":
			d.memberLeaves(session.guild, session.user(s.leave));
			return {};
		case "createChannel": {
			const c = s.createChannel;
			if (session.guild.channels.some((x) => x.name === c.name))
				throw new Error(`there is already a channel "${c.name}"`);
			addChannel(session, c);
			return {};
		}
		case "editPermissions": {
			const { channel: name, overwrites } = s.editPermissions;
			session.guild.setOverwrites(
				session.channel(name),
				toOverwrites(session, overwrites, `#${name}`),
			);
			return {};
		}
		default:
			throw new Error(`${kind} sends Discord nothing`);
	}
}

function click(session: Session, s: StepOf<"click">, at: At): Sent {
	const button = (v: ViewMessage) =>
		typeof s.click === "number"
			? allComponents(v.components).filter(
					(c) => c.type === COMPONENT.BUTTON,
				)[s.click - 1]
			: findButton(v, s.click);
	const source = pick(
		session,
		at,
		s.on,
		(v) => !!button(v),
		`a button "${s.click}"`,
	);
	const b = button(session.view(source))!; // pick checked it
	if (b.url) throw new Error(`[${s.click}] is a link (${b.url})`);
	if (b.disabled) throw new Error(`[${s.click}] is disabled`);
	return {
		interaction: session.discord.clickButton(source, at.user, b.custom_id!),
		source,
	};
}

function select(session: Session, s: StepOf<"select">, at: At): Sent {
	const source = pick(
		session,
		at,
		s.on,
		(v) => !!findSelect(v, s.placeholder),
		"a select menu",
	);
	const sel = findSelect(session.view(source), s.placeholder)!; // pick checked it
	const { values, resolved } = selectValues(session, sel, s.select);
	return {
		interaction: session.discord.chooseInSelect(
			source,
			at.user,
			sel.custom_id!,
			values,
			resolved,
		),
		source,
	};
}

function react(session: Session, s: StepOf<"react">, at: At): void {
	// Discord has no reactions on ephemeral messages
	const msg = pickShared(session, at, s.on);
	const custom = /^:(\w+):$/.exec(s.react);
	const emoji = custom ? session.emojis.get(custom[1]!) : undefined;
	if (custom && !emoji)
		throw new Error(`no custom emoji ${s.react} in the world`);
	session.discord.userReacts(msg, at.user, emoji ?? s.react);
}

export function check(
	session: Session,
	e: Expectation,
	channel: FakeChannel,
	user: FakeUser,
) {
	if (e.channel) session.channel(e.channel);
	if (e.last) {
		const m = session.messagesFor(channel, user).at(-1);
		if (!m) throw new Error(`#${channel.name} is empty`);
		const v = session.view(m);
		const text = messageTranscript(v, session.names());
		const fail = (why: string) => {
			throw new Error(`${why}; the last message is:\n${text}`);
		};
		const want = e.last;
		if (want.from === "bot" && !v.author.bot) fail("not from the bot");
		if (want.from && want.from !== "bot" && v.author.name !== want.from)
			fail(`not from ${want.from}`);
		for (const c of [want.contains ?? []].flat()) {
			const shown = asShown(session, c, session.names());
			if (!text.includes(shown)) fail(`it doesn't contain "${shown}"`);
		}
		if (want.ephemeral !== undefined && want.ephemeral !== !!v.ephemeralFor)
			fail(want.ephemeral ? "not ephemeral" : "ephemeral");
		if (want.buttons) {
			const labels = allComponents(v.components)
				.filter((c) => c.type === COMPONENT.BUTTON)
				.map((b) => `[${buttonText(b)}]`);
			const expected = want.buttons.map((b) => `[${b}]`);
			if (JSON.stringify(labels) !== JSON.stringify(expected))
				fail(`buttons ${labels.join(" ")}, not ${expected.join(" ")}`);
		}
	}
}

/**
 * A flow's text as a transcript shows it, to find in one: templates filled in, then
 * mentions and custom emoji as their names ("{member}" is "@member").
 */
function asShown(session: Session, text: string, names: Names): string {
	return plainText(session.expand(text), names);
}
