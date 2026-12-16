// Help as the website shows it, played on the real bot: the page /help shows for every topic
// (its panel's content, without the buttons that move around in help), and the example
// flows (demo/flows/examples/, each a command's examples). Every /help must answer with a
// panel and every example step must succeed, so a broken example fails here and not in the
// website build; the examples' channels are snapshotted.
//
// With HELP_SITE_OUT=<file> it also writes them drawn as Discord draws them (the demo's
// renderer, demo/ui/render.ts) for the website (src/bot/site/sitegen.ts): the website build does
// that (npm run docs:record); the output is a build product, never committed.

import fs from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { dumpDocs } from "../harness/gen-docs/pages";
import { parseFlow, type Flow } from "../../sim/flow/format";
import { FLAG, type ViewMessage } from "../../sim/flow/view";
import { FlowSession, runFlow } from "../../sim/flow/runner";
import { renderMessages } from "../../demo/ui/render";

const OUT = process.env.HELP_SITE_OUT;
/** Discord's component type of a container */
const CONTAINER = 17;
const DIR = path.join(__dirname, "../../demo/flows/examples");

/** What sitegen reads (src/bot/site/sitegen.ts HelpSite). */
type HelpSite = {
	/** each topic page's panel, by docs path */
	panels: Record<string, string>;
	examples: { command: string; description?: string; html: string }[];
};
const site: HelpSite = { panels: {}, examples: [] };

/** A channel's messages as `user` sees them, drawn as the demo draws them. */
function draw(
	session: FlowSession,
	channel: string,
	user: string,
	edit: (m: ViewMessage) => ViewMessage = (m) => m,
): string {
	const me = session.user(user);
	const html = renderMessages(
		session
			.messagesFor(session.channel(channel), me)
			.map((m) => edit(session.view(m))),
		{ names: session.names(), me: me.id },
	);
	return `<div class="ip-discord">${html}</div>`;
}

/** A help page as the website shows it: its content alone, not who asked or help's menu. */
function helpContent(m: ViewMessage): ViewMessage {
	const { interaction: _asked, ephemeralFor: _for, ...rest } = m;
	return {
		...rest,
		components: m.components.filter((c) => c.type === CONTAINER),
	};
}

describe("help as the website shows it", () => {
	// seeded, so a random answer (pong, needle, bubblewrap) is the same on every run
	const t = useBot({ env: { INTERPUNCT_TEST_RANDOM_SEED: "1" } });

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
			if (!r.ok || !reply || (reply.flags & FLAG.V2) === 0)
				failed.push(`${topic}: ${r.error ?? "no panel"}`);
			else
				site.panels[topic] = draw(
					session,
					"general",
					"you",
					helpContent,
				);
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
			const { session, failed } = await runFlow(t.discord, flow);
			expect(
				failed && `${failed.text}: ${failed.error}`,
				"a step failed",
			).toBeUndefined();
			const { as, in: channel } = session.current!; // the world is built
			expect(
				t.discord.redact(session.transcript(channel, as)),
			).toMatchSnapshot();
			site.examples.push({
				command: flow.command!,
				...(flow.description && { description: flow.description }),
				html: draw(session, channel, as),
			});
		}, 60_000);
});
