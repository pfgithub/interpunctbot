import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { useBot } from "../harness/bot";
import { layoutText } from "../harness/layout";
import { FlowSession } from "../../sim/flow/runner";
import { messageTranscript } from "../../sim/flow/view";
import type { Step } from "../../sim/flow/format";
import { postsAnswering } from "../harness/conversation";
import { sleep } from "../../src/lib/sleep";
import type { FakeUser } from "../../sim/fake-discord";

describe("misc commands", () => {
	const t = useBot();

	function setup() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const member = guild.addUser("member");
		t.discord.deliverGuild(guild);
		return { guild, general, member, owner: guild.owner };
	}

	async function run(
		channel: ReturnType<typeof setup>["general"],
		user: FakeUser,
		cmd: string,
	) {
		return (await postsAnswering(t.discord, channel, user, cmd)).map(
			(c) =>
				t.discord.redact(
					// a Components v2 layout (help's panel) as its text and buttons
					c.body.components?.length
						? layoutText(c.body)
						: (c.body.content ?? ""),
				) + (c.body.embeds?.length ? " [embed]" : ""),
		);
	}

	it("ping", async () => {
		const s = setup();
		const [reply] = await run(s.general, s.member, "ip!ping");
		expect(reply).toBe("<@<user:member>>, Pong!");
	});

	it("help (top level)", async () => {
		const s = setup();
		expect(await run(s.general, s.member, "ip!help")).toMatchSnapshot();
	});

	it("every docs page linked from an error exists", async () => {
		// paths passed to docsError(ctx, ...) and docsUsage(ctx, ...) in the source; a missing
		// one would show "Uh oh! This is an invalid message:( /path ):"
		const files = readdirSync("src", {
			recursive: true,
			encoding: "utf8",
		}).filter((f) => f.endsWith(".ts"));
		const paths = new Set<string>();
		for (const f of files) {
			for (const m of readFileSync(join("src", f), "utf8").matchAll(
				/(?:docsError|docsUsage)\(\s*(?:ctx,\s*)?"([^"]+)"/g,
			))
				paths.add(m[1]!);
		}
		expect(paths.size).toBeGreaterThan(3);
		const s = setup();
		for (const p of [...paths].sort()) {
			const [reply] = await run(s.general, s.member, "ip!help " + p);
			expect(reply, p).toContain(
				"<https://interpunct.info" + p + "?syntax=text>",
			);
		}
	});

	it("help for a command", async () => {
		const s = setup();
		expect(
			await run(s.general, s.member, "ip!help purge"),
		).toMatchSnapshot();
	});

	it("about / invite", async () => {
		const s = setup();
		expect(await run(s.general, s.member, "ip!about")).toMatchSnapshot();
		expect(await run(s.general, s.member, "ip!invite"))
			.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, Add inter·punct to a server where you have Manage Server. It posts where to start in the server's system channel.
				[Add inter·punct](<https://interpunct.info/invite>) [Support server](<https://interpunct.info/support>)",
				]
			`);
	});

	it("deprecated commands point to their replacement", async () => {
		const s = setup();
		expect(await run(s.general, s.owner, "ip!settings prefix"))
			.toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, \`ip!settings prefix\` has a new home. Open </settings:<id>>, then **General**.",
				]
			`);
		expect(await run(s.general, s.owner, "ip!spacechannels"))
			.toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:0> \`ip!spaceChannels\` has been renamed to \`ip!channels spacing\` as part of Interpunct Bot 2.0. See </help:<id>> for more information. Join the support server in \`ip!about\` if you have any issues.",
				]
			`);
	});

	it("a renamed command's notice names both names with the prefix, as the moved and removed ones do", async () => {
		const s = setup();
		const [renamed] = await run(s.general, s.owner, "ip!spacechannels");
		expect(renamed).toContain(
			"`ip!spaceChannels` has been renamed to `ip!channels spacing`",
		);
		const [moved] = await run(s.general, s.owner, "ip!settings prefix");
		expect(moved).toContain("`ip!settings prefix` has a new home");
	});

	it("removed commands explain why", async () => {
		const s = setup();
		expect(await run(s.general, s.owner, "ip!channels spacing"))
			.toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:0> The command \`ip!channels spacing\` has been removed as part of inter·punct bot version 3.0.

				Discord no longer lets bots put spaces in channel names.
				> Join the support server to complain if this removal affects you: <https://interpunct.info/support>",
				]
			`);
		expect(await run(s.general, s.owner, "ip!settings permreplacements"))
			.toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:0> The command \`ip!settings permreplacements\` has been removed as part of inter·punct bot version 3.0.

				Permreplacements were never tested and probably didn't work.
				> Join the support server to complain if this removal affects you: <https://interpunct.info/support>",
				]
			`);
		expect(await run(s.general, s.owner, "ip!vote cats are great"))
			.toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:0> The command \`ip!vote\` has been removed.

				Discord has built-in polls now: use the + button next to the message box, then Create Poll.
				> Join the support server to complain if this removal affects you: <https://interpunct.info/support>",
				]
			`);
		expect(await run(s.general, s.owner, "ip!vote2 tabs are better"))
			.toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:0> The command \`ip!vote2\` has been removed.

				Discord has built-in polls now: use the + button next to the message box, then Create Poll.
				> Join the support server to complain if this removal affects you: <https://interpunct.info/support>",
				]
			`);
		expect(await run(s.general, s.owner, "ip!spyfall"))
			.toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:0> The command \`ip!spyfall\` has been removed.

				It hadn't worked for a long time.
				> Join the support server to complain if this removal affects you: <https://interpunct.info/support>",
				]
			`);
	});

	it("the listRoles notice says how to see a role's ID", async () => {
		const s = setup();
		const [reply] = await run(s.general, s.owner, "ip!listRoles");
		expect(reply).toContain(
			"has been removed as part of inter·punct bot version 3.0.\n\nTo see a role's ID, turn on Developer Mode",
		);
	});

	it("log commands say logging was removed", async () => {
		const s = setup();
		expect(await run(s.general, s.owner, "ip!log download"))
			.toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:0> I don't keep message logs any more: Discord's rules for them changed. If you need logs, another bot can keep them. Questions: <https://interpunct.info/support>",
				]
			`);
	});

	it("commands in DMs use the default prefix and refuse guild-only commands", async () => {
		const s = setup();
		const dm = t.discord.dmChannelFor(s.member);
		expect(await run(dm, s.member, "ip!test")).toMatchInlineSnapshot(`
			[
			  "<@<user:member>>, <:success:0> I'm online and can reply.",
			]
		`);
		expect(await run(dm, s.member, "ip!purge 5")).toMatchInlineSnapshot(`
			[
			  "<@<user:member>>, <:error:0> You can only use </purge:<id>> in a server, not in DMs.",
			]
		`);
	});

	it("edits to messages are not treated as new commands", async () => {
		const s = setup();
		const msg = t.discord.userSends(s.general, s.member, "hello");
		await t.discord.barrier(s.general);
		const start = t.discord.mark();
		msg.content = "ip!test";
		t.discord.dispatch("MESSAGE_UPDATE", {
			id: msg.id,
			channel_id: msg.channel_id,
			guild_id: msg.guild_id,
			content: "ip!test",
			author: msg.author,
			edited_timestamp: new Date().toISOString(),
		});
		await sleep(500);
		expect(t.discord.callsSince(start, (c) => c.method !== "GET")).toEqual(
			[],
		);
	});

	describe("leftovers", () => {
		it("pong (10% chance to miss)", async () => {
			const s = setup();
			const [reply] = await run(s.general, s.member, "ip!pong");
			expect([
				"<@<user:member>>, Ping!",
				"<@<user:member>>, \\*misses\\*",
			]).toContain(reply);
		});

		it("crash / warn / eval (the eval is fake)", async () => {
			t.bot.allowErrorLogs();
			const s = setup();
			const crash = (await run(s.general, s.member, "ip!crash"))[0]!;
			expect(crash.replace(/`\w+`/g, "`CODE`")).toMatchInlineSnapshot(
				`"<@<user:member>>, <:error:0> Something went wrong on my side, and I couldn't finish that. Try again in a minute. If it happens again, tell the support server this code: \`CODE\`. [Support server](<https://interpunct.info/support>)"`,
			);
			expect(await run(s.general, s.member, "ip!warn"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>, <:warning:0> warning",
					]
				`);
			expect(await run(s.general, s.member, "ip!eval 1 + 1"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>, 2",
					]
				`);
		});

		it("spooky: a Boo! button that answers 👻", async () => {
			const s = setup();
			const start = t.discord.mark();
			t.discord.userSends(s.general, s.member, "ip!spooky");
			const call = await t.discord.waitForBotMessage(s.general, {
				after: start,
			});
			expect(call.body.content).toBe("spooky");
			const msg = t.discord.botMessagesIn(s.general).at(-1)!;
			const ix = t.discord.clickButton(
				msg,
				s.member,
				call.body.components[0].components[0].custom_id,
			);
			const r = await t.discord.waitForInteractionResponse(ix);
			expect(t.discord.redact(r)).toMatchInlineSnapshot(`
				{
				  "data": {
				    "allowed_mentions": {
				      "parse": [],
				      "roles": [],
				      "users": [],
				    },
				    "components": [
				      {
				        "components": [
				          {
				            "custom_id": "#0#boo_pick",
				            "max_values": 3,
				            "min_values": 1,
				            "options": [
				              {
				                "label": "Hi!",
				                "value": "one",
				              },
				              {
				                "description": "desc",
				                "label": "Bye",
				                "value": "two",
				              },
				              {
				                "description": "woah",
				                "label": "Hmm",
				                "value": "three",
				              },
				            ],
				            "placeholder": "default",
				            "type": 3,
				          },
				        ],
				        "type": 1,
				      },
				    ],
				    "content": "👻",
				    "flags": 64,
				  },
				  "kind": "callback",
				  "type": 4,
				}
			`);
		});

		it("spooky's sample select says the choices back", async () => {
			const s = setup();
			const start = t.discord.mark();
			t.discord.userSends(s.general, s.member, "ip!spooky");
			const call = await t.discord.waitForBotMessage(s.general, {
				after: start,
			});
			const msg = t.discord.botMessagesIn(s.general).at(-1)!;
			const boo = t.discord.clickButton(
				msg,
				s.member,
				call.body.components[0].components[0].custom_id,
			);
			const menu = await t.discord.waitForInteractionResponse(boo);
			const reply = t.discord.replyMessage(boo);
			const pick = t.discord.chooseInSelect(
				reply,
				s.member,
				menu.data.components[0].components[0].custom_id,
				["one", "three"],
			);
			const r = await t.discord.waitForInteractionResponse(pick);
			expect(r.data.content).toBe("You chose: one, three");
		});

		it("log enable / disable / reset", async () => {
			const s = setup();
			expect(await run(s.general, s.owner, "ip!log enable"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:owner>>, <:error:0> I don't keep message logs any more: Discord's rules for them changed. If you need logs, another bot can keep them. Questions: <https://interpunct.info/support>",
					]
				`);
			expect(await run(s.general, s.owner, "ip!log disable"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:owner>>, <:error:0> Logs are already disabled.",
					]
				`);
			expect(await run(s.general, s.owner, "ip!log reset"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:owner>>, <:error:0> Logging isn't on in this server, so there are no logs to reset.",
					]
				`);
		});

		it("givetext / giveemoji point to /panel; postmsg was removed", async () => {
			const s = setup();
			for (const cmd of ["givetext hello", "giveemoji nope"])
				expect(await run(s.general, s.member, "ip!" + cmd)).toEqual([
					`<@<user:member>>, \`ip!${cmd.split(" ")[0]}\` has a new home. Messages with buttons are made in one place now: </panel:<id>>, then **Add role buttons** and **Post**. To change one you posted, right-click it → **Apps** → **interpunct** → **Edit buttons**.`,
				]);
			// postmsg (a message-creator code for a long-text prompt) was removed with the codes
			const [postmsg] = await run(s.general, s.member, "ip!postmsg");
			expect(postmsg).toContain("I don't know the command `ip!postmsg`");
		});

		it("createthread was removed", async () => {
			const s = setup();
			const [reply] = await run(s.general, s.member, "ip!createthread");
			expect(reply).toContain(
				"I don't know the command `ip!createthread`",
			);
		});
	});
});

// `ip!fun disable` moved to /settings → General (src/bot/features/settings/home.ts), which
// a flow session clicks through as in demo/flows/story-settings.json. Its own bot: the
// session stores interaction replies as messages.
describe("fun on and off", () => {
	const t = useBot();

	it("turning fun off in /settings blocks fun commands; turning it on restores them", async () => {
		const session = new FlowSession(t.discord, {
			users: [{ name: "owner", owner: true }, { name: "member" }],
			channels: [{ name: "general" }],
		});
		expect((await session.start()).every((r) => r.ok)).toBe(true);
		const step = async (as: string, s: Step) => {
			const r = await session.run({ as, in: "general", ...s });
			expect(r.error, JSON.stringify(s)).toBeUndefined();
		};
		/** the newest message `as` sees that has `text` (any, without) */
		const last = (as: string, text = "") =>
			t.discord.redact(
				session
					.messagesFor(session.channel("general"), session.user(as))
					.map((m) =>
						messageTranscript(session.view(m), session.names()),
					)
					.filter((m) => m.includes(text))
					.at(-1)!,
			);
		const GENERAL = "Who can change settings";
		const general = { contains: GENERAL };

		await step("owner", { slash: "settings" });
		// General's →
		await step("owner", {
			click: 10,
			on: { contains: "inter·punct settings" },
		});
		await step("owner", { click: "Turn off", on: general });
		expect(last("owner", GENERAL)).toContain(
			"**Fun commands and games:** off",
		);
		await step("member", { send: "ip!tiny abc" });
		expect(last("member")).toMatchInlineSnapshot(`
			"inter·punct:
			  @member, :error: Fun commands and games are turned off on this server. A server admin can turn them on in /settings → General."
		`);
		// eval is a joke, so it's a fun command
		await step("member", { send: "ip!eval 1 + 1" });
		expect(last("member")).toMatchInlineSnapshot(`
			"inter·punct:
			  @member, :error: Fun commands and games are turned off on this server. A server admin can turn them on in /settings → General."
		`);

		await step("owner", { click: "Turn on", on: general });
		expect(last("owner", GENERAL)).toContain(
			"**Fun commands and games:** on",
		);
		await step("member", { send: "ip!tiny abc" });
		expect(last("member")).toMatchInlineSnapshot(`
			"inter·punct:
			  @member, ᵃᵇᶜ"
		`);
	});
});
