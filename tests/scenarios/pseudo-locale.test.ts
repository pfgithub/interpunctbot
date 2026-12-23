// Every word the bot shows comes from a catalog: with the pseudo-locale
// (INTERPUNCT_TEST_PSEUDO_LOCALE, src/bot/pseudo-locale.ts) each catalog text is in ⟦ ⟧, so
// what a user sees, taken out of those, is only what the catalogs put in their texts on
// purpose: mentions, links, names and numbers.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { wireSince } from "../harness/wire";
import type { FakeMessage } from "../../sim/fake-discord";
import { allComponents, type Component } from "../../sim/flow/view";

/** The texts a user sees in what was sent: message and embed text, labels, placeholders. */
function shownTexts(value: unknown, key = "", out: string[] = []): string[] {
	if (typeof value === "string") {
		if (SHOWN.has(key)) out.push(value);
	} else if (Array.isArray(value)) {
		for (const v of value) shownTexts(v, key, out);
	} else if (typeof value === "object" && value) {
		// an emoji's name isn't shown: Discord draws the emoji
		if (key === "emoji") return out;
		for (const [k, v] of Object.entries(value)) shownTexts(v, k, out);
	}
	return out;
}
const SHOWN = new Set([
	"content",
	"label",
	"placeholder",
	"description",
	"title",
	"name",
	"text",
]);

/** `text` without the catalog's parts, mentions and links. */
function outsideCatalog(text: string): string {
	let rest = text;
	for (;;) {
		const next = rest.replace(/⟦[^⟦⟧]*⟧/g, " ");
		if (next === rest) break;
		rest = next;
	}
	return (
		rest
			// a text cut to fit (a slash command's description: its first sentence, at most
			// 100 characters) has lost its ⟧
			.replace(/⟦[^⟦⟧]*$/, " ")
			.replace(/<[^>\s]+>/g, " ")
			.replace(/https?:\/\/\S+/g, " ")
	);
}

type CommandOption = {
	type: number;
	name: string;
	required?: boolean;
	options?: CommandOption[];
};

/** Each way to run `cmd` with no options typed: itself, or each subcommand that needs none. */
function callsOf(cmd: { name: string; options?: CommandOption[] }): {
	name: string;
	options: unknown[];
}[] {
	const subs = (cmd.options ?? []).filter(
		(o) => o.type === 1 || o.type === 2,
	);
	if (!subs.length)
		return (cmd.options ?? []).some((o) => o.required)
			? []
			: [{ name: cmd.name, options: [] }];
	return subs.flatMap((sub) => {
		if (sub.type === 2)
			return (sub.options ?? [])
				.filter((o) => !(o.options ?? []).some((x) => x.required))
				.map((o) => ({
					name: cmd.name,
					options: [
						{
							type: 2,
							name: sub.name,
							options: [{ type: 1, name: o.name, options: [] }],
						},
					],
				}));
		return (sub.options ?? []).some((o) => o.required)
			? []
			: [
					{
						name: cmd.name,
						options: [{ type: 1, name: sub.name, options: [] }],
					},
				];
	});
}

describe("pseudo-locale", () => {
	const t = useBot({ env: { INTERPUNCT_TEST_PSEUDO_LOCALE: "1" } });

	function setup() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		t.discord.deliverGuild(guild);
		return { guild, general, owner: guild.owner };
	}

	/** What a user sees in what the bot sent since `start` that isn't from a catalog. */
	function leaksSince(start: number, what: string): string[] {
		return shownTexts(wireSince(t.discord, start))
			.filter((shown) => /\p{L}{2,}/u.test(outsideCatalog(shown)))
			.map((shown) => `${what}: ${shown}`);
	}

	/** Each slash command run with no options typed, as `user`. */
	function slashCalls() {
		return [...t.discord.registeredCommands.values()].flatMap((c) =>
			callsOf(c as { name: string; options?: CommandOption[] }),
		);
	}

	/** Runs `call` as the server's owner; its reply message, if it has one. */
	async function run(
		s: ReturnType<typeof setup>,
		call: { name: string; options: unknown[] },
	): Promise<FakeMessage | undefined> {
		const ix = t.discord.slashCommand(
			s.general,
			s.owner,
			call.name,
			call.options,
		);
		await t.discord.waitForInteractionResponse(ix).catch(() => undefined);
		await t.discord.barrier(s.general);
		try {
			return t.discord.replyMessage(ix);
		} catch {
			return undefined;
		}
	}

	it("the slash commands' descriptions", () => {
		const descriptions: string[] = [];
		const walk = (o: unknown): void => {
			if (Array.isArray(o)) o.forEach(walk);
			else if (typeof o === "object" && o)
				for (const [k, v] of Object.entries(o))
					if (k === "description" && typeof v === "string")
						descriptions.push(v);
					else walk(v);
		};
		walk([...t.discord.registeredCommands.values()]);
		expect(descriptions.length).toBeGreaterThan(40);
		expect(
			descriptions.filter((d) => /\p{L}{2,}/u.test(outsideCatalog(d))),
		).toEqual([]);
	});

	it("every slash command that needs no options", async () => {
		const s = setup();
		const leaks: string[] = [];
		const calls = slashCalls();
		expect(calls.length).toBeGreaterThan(20);
		for (const call of calls) {
			const start = t.discord.mark();
			await run(s, call);
			leaks.push(
				...leaksSince(
					start,
					`/${call.name} ${JSON.stringify(call.options)}`,
				),
			);
		}
		expect(leaks).toEqual([]);
	}, 120_000);

	it("each command typed, and its help page", async () => {
		const s = setup();
		const leaks: string[] = [];
		const names = new Set(slashCalls().map((c) => c.name));
		const start = t.discord.mark();
		for (const name of names)
			for (const typed of [`ip!${name}`, `ip!help ${name}`]) {
				const before = t.discord.mark();
				t.discord.userSends(s.general, s.owner, typed);
				await t.discord.barrier(s.general);
				leaks.push(...leaksSince(before, typed));
			}
		// an answer to each
		expect(shownTexts(wireSince(t.discord, start)).length).toBeGreaterThan(
			names.size * 2,
		);
		expect(leaks).toEqual([]);
	}, 120_000);

	it("each button and menu choice of their replies", async () => {
		const s = setup();
		const leaks: string[] = [];
		let pressed = 0;
		for (const call of slashCalls()) {
			const reply = await run(s, call);
			if (!reply) continue;
			// each pressed on the reply as it first showed
			const shown = t.discord.olderRender(reply);
			for (const c of allComponents(shown.components as Component[])) {
				if (c.custom_id === undefined) continue;
				const what = `/${call.name} ${JSON.stringify(call.options)} → ${c.custom_id}`;
				const start = t.discord.mark();
				const first = (
					c.options as { value: string }[] | undefined
				)?.[0];
				const ix =
					c.type === 2
						? t.discord.clickButton(shown, s.owner, c.custom_id)
						: c.type === 3 && first
							? t.discord.chooseInSelect(
									shown,
									s.owner,
									c.custom_id,
									[first.value],
								)
							: undefined;
				if (!ix) continue;
				pressed++;
				await t.discord
					.waitForInteractionResponse(ix, { timeout: 3000 })
					.catch(() => undefined);
				await t.discord.barrier(s.general);
				leaks.push(...leaksSince(start, what));
			}
		}
		expect(pressed).toBeGreaterThan(30);
		expect(leaks).toEqual([]);
	}, 300_000);
});
