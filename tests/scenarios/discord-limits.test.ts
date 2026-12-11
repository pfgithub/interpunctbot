// Discord's length limits against user input: text that ends up in a message, a button
// label or an autocomplete choice can be longer than Discord takes. The fake refuses what
// Discord refuses (400, code 50035 "Invalid Form Body"), so these show what the user gets.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import type { FakeChannel, FakeUser } from "../harness/fake-discord";

const POST_MSG = "POST /channels/:channel_id/messages";
const CALLBACK = "POST /interactions/:interaction_id/:token/callback";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("Discord's limits on what users type", () => {
	const t = useBot();

	function setup() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const botRole = guild.roles.find((r) => r.name === "inter·punct")!;
		const role = guild.addRole("cool");
		botRole.position = 10;
		t.discord.deliverGuild(guild);
		return { guild, general, owner: guild.owner, role };
	}

	/** The messages the bot tried to post after `cmd`: status, and what Discord got. */
	async function run(channel: FakeChannel, user: FakeUser, cmd: string) {
		const start = t.discord.mark();
		t.discord.userSends(channel, user, cmd);
		await t.discord.waitForCall((c) => c.route === POST_MSG, {
			after: start,
		});
		await sleep(300);
		return t.discord
			.callsSince(
				start,
				(c) =>
					c.route === POST_MSG && c.params.channel_id === channel.id,
			)
			.map((c) => ({
				status: c.status,
				content: t.discord.redact(String(c.body.content ?? "")),
				labels: ((c.body.components ?? []) as any[]).flatMap((r) =>
					(r.components ?? []).map((b: any) => b.label as string),
				),
			}));
	}

	it("a ticket button label longer than 80 characters", async () => {
		const s = setup();
		const label = "Open a ticket ".repeat(7).trim(); // 97 characters
		const sent = await run(
			s.general,
			s.owner,
			"ip!createticketbtn " + label,
		);
		// KNOWN BUG: the label goes to Discord as typed, Discord refuses the button, and the
		// user is told the bot lacks a permission
		expect(sent.map((m) => [m.status, m.labels])).toEqual([
			[400, [label]],
			[200, []],
		]);
		expect(sent[1]!.content).toContain(
			"does not have some of the permissions it needs",
		);
	});

	it("a role button label longer than 80 characters", async () => {
		const s = setup();
		const label = "Be cool ".repeat(12).trim(); // 95 characters
		const sent = await run(
			s.general,
			s.owner,
			`ip!grantrolebtn \`${label}\` <@&${s.role.id}>`,
		);
		// KNOWN BUG: the label goes to Discord as typed, Discord refuses the button, and the
		// user is told the bot lacks a permission
		expect(sent.map((m) => [m.status, m.labels])).toEqual([
			[400, [label]],
			[200, []],
		]);
		expect(sent[1]!.content).toContain(
			"does not have some of the permissions it needs",
		);
	});

	it("a custom command whose text is one line close to 2000 characters", async () => {
		const s = setup();
		const text = "x".repeat(1990);
		await run(s.general, s.owner, "ip!command add long " + text);
		const sent = await run(s.general, s.owner, "ip!long");
		// KNOWN BUG: `<@user>, ` makes the line longer than 2000 characters, and a single line
		// can't be split at newlines: the command fails with the internal error
		expect(sent.map((m) => m.status)).toEqual([200]);
		expect(sent[0]!.content).toContain(
			"An internal error occured while running this command.",
		);
	});

	it("a typed duration longer than an autocomplete choice may be", async () => {
		const s = setup();
		const start = t.discord.mark();
		t.discord.autocomplete(s.general, s.owner, "autodelete", [
			{
				type: 2,
				name: "add",
				options: [
					{
						type: 1,
						name: "prefix",
						options: [
							{ type: 3, name: "prefix", value: "!!" },
							{
								type: 3,
								name: "time",
								value: "1h " + "2".repeat(120),
								focused: true,
							},
						],
					},
				],
			},
		]);
		await t.discord.waitForCall((c) => c.route === CALLBACK, {
			after: start,
		});
		const [call] = t.discord.callsSince(start, (c) => c.route === CALLBACK);
		// KNOWN BUG: the choices echo what was typed; one is longer than 100 characters and
		// Discord refuses the whole list (the user sees no suggestions)
		expect(call!.status).toBe(400);
	});
});
