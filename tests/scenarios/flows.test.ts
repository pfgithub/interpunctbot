// The flows in demo/flows/ (the demo's scripted scenarios, demo/README.md) run here
// against the real bot, exactly as the demo plays them: every step must succeed, and what
// each channel ends up showing is snapshotted. Some are conversions of scenario tests,
// which stay as they are: connect4 (button-games.test.ts, "join → four in a column wins"),
// ticket (ticket-commands.test.ts, the welcome message), msgs-send and edit-from-menu
// (message-tools.test.ts) and text-commands (fun.test.ts, tiny and award). The ux-* flows
// show the UX style guide's samples (plans/ux-style.md): they run with the samples on.

import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { parseFlow } from "../../demo/flow/flow";
import { runFlow } from "../../demo/flow/runner";

const DIR = path.join(__dirname, "../../demo/flows");
const all = fs
	.readdirSync(DIR)
	.filter((f) => f.endsWith(".json"))
	.sort();
const isSample = (f: string) => f.startsWith("ux-");
const files = all.filter((f) => !isSample(f));
const samples = all.filter(isSample);

/**
 * Plays the flow: every step must succeed; returns what each channel shows. `skips`:
 * whether optional steps may find nothing to act on.
 */
async function play(t: ReturnType<typeof useBot>, file: string, skips = true) {
	const flow = parseFlow(
		JSON.parse(fs.readFileSync(path.join(DIR, file), "utf8")),
		file,
	);
	const from = t.bot.output().length;
	const { session, results, failed } = await runFlow(t.discord, flow);
	expect(
		failed && `${failed.text}: ${failed.error}`,
		"a step failed",
	).toBeUndefined();
	expect(results.filter((r) => r.timedOut)).toEqual([]);
	if (!skips) expect(results.filter((r) => r.skipped)).toEqual([]);
	expect(t.bot.output().slice(from)).not.toMatch(/unhandled rejection/);
	const channels = [...t.discord.channels.values()]
		.filter((c) => c.guild_id === session.guild.id && c.type !== 4)
		.map((c) => `#${c.name}\n${session.transcript(c.name) || "(empty)"}`);
	return t.discord.redact(channels.join("\n\n"));
}

describe("demo flows", () => {
	const t = useBot();

	it("there are flows", () => {
		expect(files.length).toBeGreaterThanOrEqual(5);
	});

	it("react and menu skip ephemeral messages, as Discord offers neither on them", async () => {
		const flow = parseFlow(
			{
				name: "ephemeral",
				steps: [
					{ as: "owner", in: "general", send: "ip!cube" },
					{ menu: "interpunct", on: { from: "bot" } },
					{ expect: { last: { ephemeral: true } } },
					{ react: "👍" },
					{ react: "👍", on: { last: 1 } },
				],
			},
			"ephemeral",
		);
		const { session, results } = await runFlow(t.discord, flow);
		expect(results.map((r) => r.ok)).toEqual([
			true,
			true,
			true,
			true,
			false,
		]);
		expect(results[4]!.error).toMatch(/isn't ephemeral/);
		// the first react landed on the bot's cube, under the ephemeral reply
		expect(session.transcript("general", "owner")).toMatch(
			/ip!tutorial cube\n {2}👍 1\ninter·punct \(only owner/,
		);
	}, 60_000);

	it("an optional step that finds nothing to act on is skipped", async () => {
		const flow = parseFlow(
			{
				name: "optional",
				steps: [
					{ as: "owner", in: "general", send: "hello" },
					{ click: "No such button", optional: true },
					{ click: "No such button" },
				],
			},
			"optional",
		);
		const { results } = await runFlow(t.discord, flow);
		expect(results.map((r) => [r.ok, r.skipped ?? false])).toEqual([
			[true, false],
			[true, true],
			[false, false],
		]);
	}, 60_000);

	for (const file of files) {
		it(
			file,
			async () => {
				expect(await play(t, file)).toMatchSnapshot();
			},
			60_000,
		);
	}

	// the demo plays them on both sides: on the bot as it is, the samples' buttons are
	// missing and those (optional) steps are skipped
	for (const file of samples) {
		it(`${file} plays on the bot without the samples`, async () => {
			await play(t, file);
		}, 60_000);
	}
});

describe("demo flows: the UX samples", () => {
	const t = useBot({ env: { INTERPUNCT_UX_SAMPLES: "1" } });

	it("there are samples", async () => {
		expect(samples.length).toBe(4);
		// their slash command mentions need the ids, read once the bot is ready
		await t.bot.waitForOutput(/slash commands: ids read/);
	});

	for (const file of samples) {
		it(
			file,
			async () => {
				expect(await play(t, file, false)).toMatchSnapshot();
			},
			60_000,
		);
	}
});
