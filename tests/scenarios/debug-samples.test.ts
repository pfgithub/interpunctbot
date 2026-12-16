// The debug feature's samples (src/bot/features/debug/samples.ts): spooky's select menu,
// inertmenu's inert menu and the bad-emoji retry buttons, as JSON on the wire, and how their
// text commands answer extra words, fun turned off and DMs.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { pressComponent } from "../harness/conversation";
import {
	type FakeChannel,
	type FakeMessage,
	type FakeUser,
} from "../../sim/fake-discord";
import { rowsOf } from "../harness/layout";
import { wireSince, compactSnapshots } from "../harness/wire";

const SAMPLES = ["spooky", "inertmenu"];

// one line per component: reviewable wire snapshots (harness/wire.ts compactJson)
expect.addSnapshotSerializer(compactSnapshots);

describe("debug samples", () => {
	const t = useBot();

	async function setup({ funOff = false } = {}) {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const alice = t.discord.createUser("alice");
		const bob = t.discord.createUser("bob");
		for (const u of [alice, bob]) guild.addMember(u);
		if (funOff)
			await t.bot.query(
				"insert into guilds (id, prefix, fun_enabled) values (?, 'ip!', false)",
				[guild.id],
			);
		t.discord.deliverGuild(guild);
		// the fun-off refusal links /settings once the bot has read the commands' ids
		if (funOff) await t.bot.waitForEvent({ event: "slashIdsRead" });
		return { guild, general, alice, bob };
	}

	async function text(channel: FakeChannel, user: FakeUser, cmd: string) {
		const mark = t.discord.mark();
		t.discord.userSends(channel, user, cmd);
		await t.discord.waitForBotMessage(channel, { after: mark });
		return t.discord.botMessagesIn(channel).at(-1)!;
	}

	const click = (msg: FakeMessage, user: FakeUser, customId: string) =>
		pressComponent(t.discord, msg, user, customId);

	const firstButton = (msg: { components?: unknown[] }) =>
		rowsOf(msg)[0]!.components[0]!.custom_id as string;

	/** The bot's messages for each command (redacted contents; `<board>` for components). */
	async function replies(
		channel: FakeChannel,
		user: FakeUser,
		cmds: string[],
	): Promise<Record<string, string>> {
		const out: Record<string, string> = {};
		for (const cmd of cmds) {
			const mark = t.discord.mark();
			t.discord.userSends(channel, user, cmd);
			const call = await t.discord.waitForBotMessage(channel, {
				after: mark,
			});
			out[cmd] = call.body.components?.length
				? "<board>"
				: t.discord.redact(call.body.content);
		}
		return out;
	}

	it("the old name help2 says it's inertmenu now", async () => {
		const s = await setup();
		expect(
			(await replies(s.general, s.alice, ["ip!help2"]))["ip!help2"],
		).toContain("`ip!help2` has a new home. Use `ip!inertmenu`.");
	});

	it("spooky, inertmenu and their buttons", async () => {
		const s = await setup();
		const mark = t.discord.mark();
		const spooky = await text(s.general, s.alice, "ip!spooky");
		await click(spooky, s.bob, firstButton(spooky));
		const inertmenu = await text(s.general, s.alice, "ip!inertmenu");
		await click(inertmenu, s.bob, firstButton(inertmenu));
		// the safe-mode test buttons, as bob sees them (the first press changes the message)
		const safeButtons = t.discord.olderRender(
			t.discord.botMessageWith(
				s.general,
				["#0#TESTSAFEMODE|error", "#1#TESTSAFEMODE|success"],
				"a message",
			),
		);
		const safe = await click(safeButtons, s.bob, "#0#TESTSAFEMODE|error");
		expect(safe.type).toBe(7);
		await click(safeButtons, s.bob, "#1#TESTSAFEMODE|success");
		expect(
			JSON.parse(
				JSON.stringify(wireSince(t.discord, mark)).replace(
					/fancy! a message! neat! \d+/g,
					"fancy! a message! neat! <now>",
				),
			),
		).toMatchSnapshot();
	});

	it("with words after the name", async () => {
		const s = await setup();
		expect(
			await replies(
				s.general,
				s.alice,
				SAMPLES.map((g) => `ip!${g} extra words`),
			),
		).toMatchSnapshot();
	});

	it("with fun turned off", async () => {
		const s = await setup({ funOff: true });
		expect(
			await replies(
				s.general,
				s.alice,
				SAMPLES.map((g) => `ip!${g}`),
			),
		).toMatchSnapshot();
	});

	it("in DMs", async () => {
		const s = await setup();
		const dm = t.discord.dmChannelFor(s.alice);
		expect(await replies(dm, s.alice, SAMPLES)).toMatchSnapshot();
	});
});
