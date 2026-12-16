// What a step acts on: who acts and where (At), what it sent (Sent), and the message it
// picks, or NothingToActOn when there is none.

import type { FakeChannel, FakeMessage, FakeUser } from "../fake-discord.ts";
import type { MessageRef } from "./format.ts";
import { pickMessage, type ViewMessage } from "./view.ts";
import type { FlowSession } from "./runner.ts";

/** What picking a message reads of the session. */
type Session = Pick<FlowSession, "messagesFor" | "names" | "view">;

/** Who acts in a step, and where. */
export type At = { as: string; user: FakeUser; channel: FakeChannel };

/** What a step sent: its interaction, and the message it was on. */
export type Sent = { interaction?: { id: string }; source?: FakeMessage };

/** A click, select, react or menu found no message with what it needs. */
export class NothingToActOn extends Error {}

/** The message a step acts on (see MessageRef). */
export function pick(
	session: Session,
	{ channel, user }: At,
	ref: MessageRef | undefined,
	has: (v: ViewMessage) => boolean,
	what: string,
): FakeMessage {
	const m = pickMessage(
		session.messagesFor(channel, user).reverse(),
		(x) => session.view(x),
		ref,
		has,
		session.names(),
	);
	if (!m)
		throw new NothingToActOn(
			`no message with ${what} in #${channel.name}` +
				(ref ? ` matching ${JSON.stringify(ref)}` : ""),
		);
	return m;
}

/** The message a react or menu step acts on: one everyone sees. */
export function pickShared(
	session: Session,
	at: At,
	ref: MessageRef | undefined,
): FakeMessage {
	return pick(
		session,
		at,
		ref,
		(v) => !v.ephemeralFor,
		"a message that isn't ephemeral",
	);
}
