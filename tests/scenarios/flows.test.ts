// The flows in demo/flows/ (the demo's scripted user stories, demo/README.md) run here
// against the real bot, exactly as the demo plays them: every step must succeed, and what
// each channel ends up showing is snapshotted. A story is played along its "after" path:
// its "before" path is the bot before the change (often with commands this build no longer
// has), which the demo plays on another ref (--before).

import fs from "node:fs";
import path from "node:path";
import { ChannelType } from "discord-api-types/v10";
import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { parseFlow, type Role } from "../../sim/flow/format";
import { runFlow } from "../../sim/flow/runner";

const DIR = path.join(__dirname, "../../demo/flows");
/** The bot's timers, and the flows' pauses that wait for them, run this much faster. */
const TIMER_SCALE = 10;
const files = fs
	.readdirSync(DIR)
	.filter((f) => f.endsWith(".json"))
	.sort();

/** Plays one path of the flow: every step must succeed; returns what each channel shows. */
async function play(t: ReturnType<typeof useBot>, file: string, role: Role) {
	const flow = parseFlow(
		JSON.parse(fs.readFileSync(path.join(DIR, file), "utf8")),
		file,
	);
	const { session, results, failed } = await runFlow(
		t.discord,
		flow,
		{ timerScale: TIMER_SCALE },
		role,
	);
	expect(
		failed && `${failed.text}: ${failed.error}`,
		"a step failed",
	).toBeUndefined();
	expect(results.filter((r) => r.timedOut)).toEqual([]);
	const channels = [...t.discord.channels.values()]
		.filter(
			(c) =>
				c.guild_id === session.guild.id &&
				c.type !== ChannelType.GuildCategory,
		)
		.map((c) => `#${c.name}\n${session.transcript(c.name) || "(empty)"}`);
	// Discord's timestamps (<t:…>) show as the time they name: not the same twice
	return t.discord
		.redact(channels.join("\n\n"))
		.replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z/g, "<time>");
}

describe("demo flows", () => {
	// seeded, so a random answer (a minesweeper board) is the same on every run
	const t = useBot({
		env: { INTERPUNCT_TEST_RANDOM_SEED: "1" },
		timerScale: TIMER_SCALE,
	});

	it("there are flows", () => {
		expect(files.length).toBeGreaterThanOrEqual(1);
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

	it("a draft is typed but not sent until Enter; a drafted form merges into its submit", async () => {
		const run = async (steps: object[]) =>
			(
				await runFlow(
					t.discord,
					parseFlow({ name: "drafts", steps }, "drafts"),
				)
			).results.map((r) => r.error ?? "ok");
		expect(
			await run([
				{ as: "owner", in: "general", send: "hello", draft: true },
				{ enter: true },
				{ expect: { last: { contains: "hello" } } },
				{ menu: "interpunct", on: { contains: "hello" } },
				{ click: "Save as a saved reply" },
				{ submit: { Name: "greet" }, draft: true },
				{ submit: {} },
				{ send: "ip!greet" },
				{ expect: { last: { from: "bot", contains: "hello" } } },
			]),
		).toEqual(Array(9).fill("ok"));
		// typed, not sent
		expect(
			await run([
				{ as: "owner", in: "general", send: "hello", draft: true },
				{ expect: { last: { contains: "hello" } } },
			]),
		).toEqual(["ok", "#general is empty"]);
		expect(
			await run([{ as: "owner", in: "general", enter: true }]),
		).toEqual([expect.stringMatching(/owner has typed nothing to send/)]);
		expect(
			await run([
				{
					as: "owner",
					in: "general",
					slash: "savedreplies add",
					options: { name: "x" },
					draft: true,
				},
			]),
			// a drafted command is checked when it's typed, not when it's sent
		).toEqual([expect.stringMatching(/no subcommand "add"/)]);
	}, 60_000);

	for (const file of files)
		for (const role of ["after"] as const)
			it(`${file} (${role})`, async () => {
				expect(await play(t, file, role)).toMatchSnapshot();
			}, 60_000);
});
