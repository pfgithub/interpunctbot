// Help on the real bot: /help answers every topic with its panel, and the example flows
// (demo/flows/examples/, each a command's examples) play through. A broken example fails
// here and not in the website build; the examples' channels are snapshotted.
//
// With HELP_SITE_OUT=<file> it also writes the examples for the website
// (src/bot/site/sitegen.ts): each step as the member saw it as they took it
// (demo/ui/frames.ts), then the channel as it ends, drawn as the demo draws Discord
// (demo/ui/render.ts). The website build does that (npm run docs:record); the output is a
// build product, never committed.

import fs from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { dumpDocs } from "../harness/gen-docs/pages";
import { parseFlow, type Flow } from "../../sim/flow/format";
import { FLAG } from "../../sim/flow/view";
import { FlowSession, type StepResult } from "../../sim/flow/runner";
import { stepsFor } from "../../sim/flow/format";
import { DEFAULT_WORLD } from "../../sim/flow/world";
import { renderMessages } from "../../demo/ui/render";
import { frameOf, type Frame } from "../../demo/ui/frames";

const OUT = process.env.HELP_SITE_OUT;
/** Discord's component type of a container */
const CONTAINER = 17;
const DIR = path.join(__dirname, "../../demo/flows/examples");
/** The bot's timers, and the examples' pauses that wait for them, run this much faster. */
const TIMER_SCALE = 10;

/** What sitegen reads (src/bot/site/pages.ts HelpSite). */
type HelpSite = {
	examples: {
		/** the flow's file name without .json (src/bot/site/shown-examples.ts) */
		file: string;
		command: string;
		description?: string;
		form?: "slash" | "text";
		frames: Frame[];
		html: string;
	}[];
};
const site: HelpSite = { examples: [] };

/** A channel's messages as `user` sees them, drawn as the demo draws them. */
function draw(session: FlowSession, channel: string, user: string): string {
	const me = session.user(user);
	return renderMessages(
		session
			.messagesFor(session.channel(channel), me)
			.map((m) => session.view(m)),
		{ names: session.names(), me: me.id },
	);
}

describe("help as the website shows it", () => {
	// seeded, so a random answer (pong, needle, bubblewrap) is the same on every run
	const t = useBot({
		env: { INTERPUNCT_TEST_RANDOM_SEED: "1" },
		timerScale: TIMER_SCALE,
	});

	afterAll(() => {
		if (!OUT) return;
		fs.mkdirSync(path.dirname(OUT), { recursive: true });
		fs.writeFileSync(OUT, JSON.stringify(site, null, "\t") + "\n");
	});

	it("/help answers every topic page with its panel", async () => {
		// the website's help page lists the topics itself (help/catalog.ts helpHomePage)
		const topics = dumpDocs()
			.pages.filter(
				(p) =>
					!p.hidden && !p.error && !p.command && p.path !== "/help",
			)
			.map((p) => p.path)
			.sort();
		expect(topics.length).toBeGreaterThan(10);
		// a member without Manage Server: the page as anyone reads it, without where things
		// stand on this server or the Open buttons ("In Discord" says where those are)
		const session = new FlowSession(t.discord, {
			users: [{ name: "owner", owner: true }, { name: "you" }],
			channels: [{ name: "general" }],
		});
		expect((await session.start()).every((r) => r.ok)).toBe(true);
		const failed: string[] = [];
		for (const topic of topics) {
			for (const m of session.messagesFor(
				session.channel("general"),
				session.user("you"),
			))
				t.discord.messages.delete(m.id);
			const r = await session.run({
				as: "you",
				in: "general",
				slash: "help",
				options: { command: topic },
			});
			const reply = session
				.messagesFor(session.channel("general"), session.user("you"))
				.map((m) => session.view(m))
				.at(-1);
			if (
				!r.ok ||
				!reply ||
				(reply.flags & FLAG.V2) === 0 ||
				!reply.components.some((c) => c.type === CONTAINER)
			)
				failed.push(`${topic}: ${r.error ?? "no panel"}`);
		}
		expect(failed).toEqual([]);
	}, 120_000);

	const files = fs
		.readdirSync(DIR)
		.filter((f) => f.endsWith(".json"))
		.sort();
	for (const file of files)
		it(`example ${file}`, async () => {
			const flow: Flow = parseFlow(
				JSON.parse(fs.readFileSync(path.join(DIR, file), "utf8")),
				file,
			);
			expect(flow.command, "an example names its command").toBeTruthy();
			// as sim/flow/runner.ts runFlow plays it, with each step drawn before it runs
			const session = new FlowSession(
				t.discord,
				flow.world ?? DEFAULT_WORLD,
				{ timerScale: TIMER_SCALE },
			);
			if (flow.allowPings) t.discord.allowPings();
			const results: StepResult[] = await session.start();
			const frames: Frame[] = [];
			for (const step of stepsFor(flow, "after")) {
				if (results.some((r) => !r.ok)) break;
				const frame = frameOf(session, step);
				if (frame) frames.push(frame);
				results.push(await session.run(step));
			}
			const failed = results.find((r) => !r.ok);
			expect(
				failed && `${failed.text}: ${failed.error}`,
				"a step failed",
			).toBeUndefined();
			const { as, in: channel } = session.current!; // the world is built
			// Discord's timestamps (<t:…>) show as the time they name: not the same twice
			expect(
				t.discord
					.redact(session.transcript(channel, as))
					.replace(
						/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z/g,
						"<time>",
					),
			).toMatchSnapshot();
			site.examples.push({
				file: file.replace(/\.json$/, ""),
				command: flow.command!,
				...(flow.description && { description: flow.description }),
				...(flow.form && { form: flow.form }),
				frames,
				html: draw(session, channel, as),
			});
		}, 60_000);
});
