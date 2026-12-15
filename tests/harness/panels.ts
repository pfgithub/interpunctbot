// Driving the bot's panels (components v2 messages with buttons and menus) from a test: the
// demo's flow steps (demo/flow) played on a guild the test built itself, and the text a
// panel shows as the demo's transcript writes it.

import { expect } from "vitest";
import type { Step } from "../../demo/flow/flow";
import { FlowSession } from "../../demo/flow/runner";
import { messageTranscript } from "../../demo/flow/view";
import type { FakeDiscord, FakeGuild } from "./fake-discord";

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
