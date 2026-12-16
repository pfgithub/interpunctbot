// What a server sees when inter·punct is added: the welcome in its system channel, with
// Open settings and Getting started, and when it isn't posted.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { parseFlow, type Step, type World } from "../../sim/flow/format";
import { runFlow } from "../../sim/flow/runner";
import { Perm, type FakeChannel } from "../../sim/fake-discord";
import { sleep } from "../../src/lib/sleep";
import { OverwriteType } from "discord-api-types/v10";

const WORLD: World = {
	guild: "Book club",
	channels: [{ name: "general" }],
	systemChannel: "general",
	users: [{ name: "owner", owner: true }, { name: "member" }],
};

const WELCOME = { last: { contains: "Thanks for adding inter·punct" } };

describe("onboarding", () => {
	const t = useBot();

	async function play(steps: Step[], world: World = WORLD) {
		const flow = parseFlow({ name: "test", world, steps }, "test");
		const r = await runFlow(t.discord, flow);
		expect(
			r.failed && `${r.failed.text}: ${r.failed.error}`,
		).toBeUndefined();
		return r.session;
	}

	it("a new server gets a welcome in its system channel; Getting started and Open settings answer only the presser", async () => {
		const s = await play([
			{ as: "owner", in: "general", expect: WELCOME },
			{ click: "Getting started", on: { contains: "Thanks for adding" } },
			{ expect: { last: { contains: "Getting started" } } },
			{ click: "Open settings", on: { contains: "Thanks for adding" } },
			{ expect: { last: { contains: "inter·punct settings" } } },
			{
				as: "member",
				click: "Open settings",
				on: { contains: "Thanks for adding" },
			},
			{ expect: { last: { contains: "Manage Server" } } },
		]);
		expect(s.transcript("general", "owner")).toMatchSnapshot();
		// the member saw the welcome and their own answer, not the owner's
		expect(s.transcript("general", "member")).not.toContain(
			"inter·punct settings",
		);
	});

	/** The bot joins a server with #general as its system channel, after `build`; what it posted there, after a moment. */
	async function joined(
		build: (
			g: ReturnType<typeof t.discord.createGuild>,
			general: FakeChannel,
		) => Promise<void> | void,
	) {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		guild.systemChannelId = general.id;
		await build(guild, general);
		t.discord.deliverGuild(guild);
		// the welcome is posted in the background as the guild arrives
		await sleep(500);
		return t.discord.botMessagesIn(general);
	}

	it("the welcome is posted when the bot joins", async () => {
		const [welcome] = await joined(() => {});
		expect(welcome?.content ?? "").toBe("");
		expect(JSON.stringify(welcome?.components)).toContain(
			"Thanks for adding inter·punct",
		);
	});

	it("a server the bot was in before (it has settings) gets no welcome", async () => {
		expect(
			await joined(async (g) => {
				await t.bot.query(
					"insert into guilds (id, prefix) values (?, ?)",
					[g.id, "ip!"],
				);
			}),
		).toEqual([]);
	});

	it("no welcome without a system channel, or where the bot can't send", async () => {
		expect(
			await joined((g) => {
				g.systemChannelId = null;
			}),
		).toEqual([]);
		expect(
			await joined((g, general) =>
				g.setOverwrites(general, [
					{
						id: g.id,
						type: OverwriteType.Role,
						allow: 0n,
						deny: Perm.SendMessages,
					},
				]),
			),
		).toEqual([]);
	});
});
