// /help's panel (src/bot/features/help/panel.ts): one private message that opens on the
// categories, lists each category's topics, turns into a topic's page, goes back up and
// jumps to any topic; Share posts the page for everyone; a member sees only what they can
// use. Every page has to fit Discord's limits, or the step fails.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { FlowSession } from "../../sim/flow/runner";
import { messageTranscript, type ViewMessage } from "../../sim/flow/view";
import type { Step } from "../../sim/flow/format";

describe("help panel", () => {
	const t = useBot();

	async function open() {
		const session = new FlowSession(t.discord, {
			users: [{ name: "owner", owner: true }, { name: "member" }],
			channels: [{ name: "general" }],
		});
		expect((await session.start()).every((r) => r.ok)).toBe(true);
		const step = async (as: string, s: Step) => {
			const r = await session.run({ as, in: "general", ...s });
			expect(r.error, JSON.stringify(s)).toBeUndefined();
		};
		/** the newest message `as` sees */
		const last = (as: string): ViewMessage =>
			session.view(
				session
					.messagesFor(session.channel("general"), session.user(as))
					.at(-1)!,
			);
		const text = (as: string) =>
			t.discord.redact(messageTranscript(last(as), session.names()));
		/** the jump menu's choices */
		const jump = (as: string) =>
			last(as)
				.components.flatMap((c) => c.components ?? [])
				.find((c) => c.placeholder === "Jump to a topic")
				?.options?.map((o) => o.label);
		return { session, step, last, text, jump };
	}

	it("opens on the categories, and each category lists its topics", async () => {
		const { step, text } = await open();
		await step("owner", { slash: "help" });
		expect(text("owner")).toMatchSnapshot("home");
		// the categories in the order the home page lists them, written out here so a
		// category missing from the catalog fails the test
		const categories = [
			{ id: "setup", name: "Set up" },
			{ id: "tickets", name: "Tickets" },
			{ id: "messages", name: "Messages and roles" },
			{ id: "moderation", name: "Moderation" },
			{ id: "games", name: "Games and fun" },
		];
		for (const [i, c] of categories.entries()) {
			await step("owner", { slash: "help" });
			// 1 is the website link beside the title, then a Browse for each category
			await step("owner", { click: i + 2 });
			expect(text("owner")).toContain(c.name);
			expect(text("owner")).toMatchSnapshot(c.id);
		}
	}, 60_000);

	it("Details opens the topic in the same message; Back goes to its category, then home", async () => {
		const { step, text, session, last } = await open();
		await step("owner", { slash: "help" });
		const id = last("owner").id;
		await step("owner", { click: 3 }); // Browse Tickets
		await step("owner", { click: "Details" });
		expect(text("owner")).toContain("## Tickets");
		expect(text("owner")).toContain("Open Tickets");
		await step("owner", { click: "‹ Back" });
		expect(text("owner")).toContain("## 🎫 Tickets");
		await step("owner", { click: "‹ Back" });
		expect(text("owner")).toContain("## inter·punct help");
		// all in the one message
		expect(last("owner").id).toBe(id);
		expect(
			session.messagesFor(
				session.channel("general"),
				session.user("owner"),
			),
		).toHaveLength(1);
	}, 60_000);

	it("the menu jumps to any topic, and a command's page goes back to its topic's category", async () => {
		const { step, text } = await open();
		await step("owner", { slash: "help", options: { command: "purge" } });
		await step("owner", { click: "‹ Back" });
		expect(text("owner")).toContain("## 🛡️ Moderation");
		await step("owner", {
			select: ["Games"],
			placeholder: "Jump to a topic",
		});
		expect(text("owner")).toContain("## Games");
	}, 60_000);

	it("a page's links are Details buttons that open the page they link to", async () => {
		const { step, text } = await open();
		await step("owner", { slash: "help", options: { command: "/arg" } });
		expect(text("owner")).toContain("- **Channels** — Give a channel");
		expect(text("owner")).not.toContain("/help command:");
		// the first link, after nothing else on the page that's pressed
		await step("owner", { click: "Details" });
		expect(text("owner")).toContain("## Channels");
	}, 60_000);

	it("help for what has no page opens the categories under the closest pages", async () => {
		const { step, text } = await open();
		await step("owner", {
			slash: "help",
			options: { command: "autodelet" },
		});
		expect(text("owner")).toContain(
			"There's no help page for `autodelet`. These are the closest.",
		);
		await step("owner", { click: "Details" });
		expect(text("owner")).toContain("### autodelete");
	}, 60_000);

	it("Share posts the page in the channel, for everyone, with who shared it", async () => {
		const { step, session } = await open();
		await step("owner", { slash: "help", options: { command: "games" } });
		await step("owner", { click: "Share" });
		const shared = session
			.messagesFor(session.channel("general"), session.user("member"))
			.map((m) => session.view(m))
			.at(-1)!;
		expect(shared.ephemeralFor).toBeUndefined();
		const text = messageTranscript(shared, session.names());
		expect(text).toContain("## Games");
		expect(text).toContain("Shared by @owner");
		// no buttons that move around in help, which would move it for everyone
		expect(text).not.toContain("Share]");
		expect(text).not.toContain("Jump to a topic");
	}, 60_000);

	it("ip!help is public: someone else's press opens their own help, and the asker's stays", async () => {
		const { step, session } = await open();
		await step("owner", { send: "ip!help" });
		const all = () =>
			session
				.messagesFor(session.channel("general"), session.user("member"))
				.map((m) => session.view(m));
		const asked = all().at(-1)!;
		expect(asked.ephemeralFor).toBeUndefined();
		await step("member", { click: 6 }); // Browse Games and fun
		const mine = all().at(-1)!;
		expect(mine.ephemeralFor).toBeDefined();
		expect(messageTranscript(mine, session.names())).toContain(
			"## 🎲 Games and fun",
		);
		// the asker's help didn't move
		const after = all().find((m) => m.id === asked.id)!;
		expect(messageTranscript(after, session.names())).toContain(
			"## inter·punct help",
		);
	}, 60_000);

	it("a member sees only the topics they can use", async () => {
		const { step, text, jump } = await open();
		await step("member", { slash: "help" });
		expect(text("member")).toMatchSnapshot("member home");
		expect(text("member")).not.toContain("Moderation");
		expect(jump("member")).not.toContain("Autodelete");
		expect(jump("member")).toContain("Games");
		await step("member", { slash: "help", options: { command: "ticket" } });
		expect(text("member")).not.toContain("Open Tickets");
		expect(text("member")).not.toContain("On this server");
	}, 60_000);
});
