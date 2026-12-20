// Autodelete from a test: adding a rule the way people do (the autodelete panel's "Add a
// rule" page, one menu per part, src/bot/features/autodelete/panel.ts, as flow steps:
// ./panels.ts), rules stored before the bot reads them, the rules it stored, and waiting
// for its deletes.

import { expect } from "vitest";
import type { Step } from "../../../sim/flow/format";
import { dbJson, type BotProcess } from "../bot";
import type { FakeDiscord, FakeMessage } from "../../../sim/fake-discord";
import { sleep } from "../../../src/lib/sleep";
import { ROUTES } from "../../../sim/fake-discord/route-names";

/** The guild's stored autodelete rules ([] when it has none). */
export async function storedRules(
	bot: BotProcess,
	guildId: string,
): Promise<unknown[]> {
	const [row] = await bot.query<{ autodelete: string | null }>(
		"select autodelete from guilds where id = ?",
		[guildId],
	);
	return row?.autodelete == null
		? []
		: dbJson<{ rules: unknown[] }>(row.autodelete).rules;
}

/** Waits for the bot to delete `msg`. */
export function waitForDelete(
	discord: FakeDiscord,
	msg: FakeMessage,
	timeout = 5000,
) {
	return discord.waitForCall(
		(c) => c.route === ROUTES.deleteMessage && c.params.message === msg.id,
		{ timeout },
	);
}

/**
 * Checks the bot never asks to delete `msg`. First it waits for the bot to handle `msg`
 * (the rules are read and any delete queued by then). Then, with `after`: a message sent
 * after `msg` that a rule with the same wait (or a longer one) deletes. Deletes run in the
 * order they are due, so once that one's delete is seen, `msg`'s would have come first.
 * With `windowMs` (where no rule is left to delete such a message): a fixed wait.
 */
export async function expectNotDeleted(
	discord: FakeDiscord,
	msg: FakeMessage,
	until: { after: FakeMessage } | { windowMs: number },
): Promise<void> {
	await discord.barrier({ id: msg.channel_id });
	if ("after" in until) await waitForDelete(discord, until.after);
	else await sleep(until.windowMs);
	expect(
		discord.calls.filter(
			(c) =>
				c.route === ROUTES.deleteMessage && c.params.message === msg.id,
		),
	).toEqual([]);
	expect(msg.deleted).toBe(false);
}

export type RuleParts = {
	/** channels' or categories' names; none: every channel */
	in?: string[];
	/** users' or roles' names; none: anyone */
	from?: string[];
	/** none: every message */
	which?: "chat" | { prefixes: string[] };
	/** typed into Custom…, like "1s" or "2 days" */
	after: string;
	/** roles' names whose messages are kept */
	keep?: string[];
};

/**
 * The steps that fill in a rule on the panel's page and add it: on the newest panel the
 * user sees (open one first, with `{ slash: "autodelete" }` or the text command).
 */
export function addRuleSteps(rule: RuleParts): Step[] {
	return [
		{ click: "Add a rule" },
		...(rule.in ? [{ select: rule.in, placeholder: "Every channel" }] : []),
		...(rule.from ? [{ select: rule.from, placeholder: "Anyone" }] : []),
		...whichSteps(rule.which),
		{ select: ["Custom…"], placeholder: "Delete after" },
		{ submit: { "Delete after": rule.after } },
		...(rule.keep ? [{ select: rule.keep, placeholder: "No one" }] : []),
		{ click: "Add the rule" },
	];
}

/** The steps that choose which messages a rule deletes: none for every message. */
function whichSteps(which: RuleParts["which"]): Step[] {
	if (!which) return [];
	if (which === "chat")
		return [{ select: ["Chat only"], placeholder: "Which messages" }];
	return [
		{
			select: ["Messages that start with some text…"],
			placeholder: "Which messages",
		},
		{ submit: { "Starting with": which.prefixes.join("\n") } },
	];
}

/**
 * An autodelete delete rule as the bot stores it (src/bot/features/autodelete/storage.ts),
 * for a guild's row seeded before the bot reads it: every message, by anyone, in every
 * channel, unless `parts` says otherwise.
 */
export function storedDeleteRule(
	id: number,
	afterMs: number,
	parts: {
		channels?: string[];
		exactChannels?: boolean;
		users?: string[];
		roles?: string[];
		messages?:
			{ type: "all" | "chat" } | { type: "prefix"; prefixes: string[] };
		keepRoles?: string[];
		onlyRoles?: string[];
		pausedIn?: string[];
	} = {},
) {
	return {
		type: "delete",
		id,
		channels: [],
		exactChannels: false,
		users: [],
		roles: [],
		messages: { type: "all" },
		afterMs,
		keepRoles: [],
		onlyRoles: [],
		disabled: false,
		pausedIn: [],
		...parts,
	};
}
