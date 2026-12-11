import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { useBot } from "../harness/bot";

const POST_MSG = "POST /channels/:channel_id/messages";

describe("misc commands", () => {
	const t = useBot();

	function setup() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const member = t.discord.makeUser("member");
		guild.addMember(member);
		t.discord.deliverGuild(guild);
		return { guild, general, member, owner: guild.owner };
	}

	async function run(
		channel: ReturnType<typeof setup>["general"],
		user: any,
		cmd: string,
		settle = 150,
	) {
		const start = t.discord.mark();
		t.discord.userSends(channel, user, cmd);
		await t.discord.waitForBotMessage(channel, { after: start });
		await new Promise((r) => setTimeout(r, settle));
		return t.discord
			.callsSince(
				start,
				(c) =>
					c.route === POST_MSG && c.params.channel_id === channel.id,
			)
			.map(
				(c) =>
					t.discord.redact(c.body.content ?? "") +
					(c.body.embeds?.length ? " [embed]" : "") +
					(c.body.components?.length ? " [components]" : ""),
			);
	}

	it("ping (10% chance to miss)", async () => {
		const s = setup();
		const [reply] = await run(s.general, s.member, "ip!ping");
		expect([
			"<@<user:member>>,  Pong!",
			"<@<user:member>>,  \\*misses\\*",
		]).toContain(reply);
	});

	it("help (top level)", async () => {
		const s = setup();
		expect(await run(s.general, s.member, "ip!help")).toMatchSnapshot();
	});

	it("every docs page linked from an error exists", async () => {
		// paths passed to info.docs(...) in the source; a missing one used to show
		// "Uh oh! This is an invalid message:( /path ):"
		const files = readdirSync("src", {
			recursive: true,
			encoding: "utf8",
		}).filter((f) => f.endsWith(".ts"));
		const paths = new Set<string>();
		for (const f of files) {
			for (const m of readFileSync(join("src", f), "utf8").matchAll(
				/\.docs\(\s*"([^"]+)"/g,
			))
				paths.add(m[1]);
		}
		expect(paths.size).toBeGreaterThan(10);
		const s = setup();
		for (const p of [...paths].sort()) {
			const [reply] = await run(s.general, s.member, "ip!help " + p, 0);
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
			  "<@<user:member>>,  Invite: <https://interpunct.info/invite>",
			]
		`);
	});

	it("deprecated commands point to their replacement", async () => {
		const s = setup();
		expect(await run(s.general, s.owner, "ip!settings prefix"))
			.toMatchInlineSnapshot(`
			[
			  "<@<user:owner>>, <:error:<id>> \`settings prefix\` has been renamed to \`set prefix [new prefix]\` as part of Interpunct Bot 3.0. See \`help\` for more information. Join the support server in \`about\` if you have any issues.",
			]
		`);
		expect(await run(s.general, s.owner, "ip!spacechannels"))
			.toMatchInlineSnapshot(`
			[
			  "<@<user:owner>>, <:error:<id>> \`spaceChannels\` has been renamed to \`channels spacing\` as part of Interpunct Bot 2.0. See \`help\` for more information. Join the support server in \`about\` if you have any issues.",
			]
		`);
	});

	it("removed commands explain why", async () => {
		const s = setup();
		expect(await run(s.general, s.owner, "ip!channels spacing"))
			.toMatchInlineSnapshot(`
			[
			  "<@<user:owner>>, <:error:<id>> The command \`ip!channels spacing\` has been removed as part  of inter·punct bot version 3.0.

			Unfortunately, discord has removed the ability for bots to put spaces in channel names.	
			> Join the support server to complain if this removal affects you: <https://interpunct.info/support>",
			]
		`);
		expect(await run(s.general, s.owner, "ip!settings permreplacements"))
			.toMatchInlineSnapshot(`
			[
			  "<@<user:owner>>, <:error:<id>> The command \`ip!settings permreplacements\` has been removed as part  of inter·punct bot version 3.0.

			Permreplacements were never tested and probably didn't work.	
			> Join the support server to complain if this removal affects you: <https://interpunct.info/support>",
			]
		`);
		expect(await run(s.general, s.owner, "ip!vote cats are great"))
			.toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:<id>> The command \`ip!vote\` has been removed as part  of inter·punct bot version 2026-12-11.

				Discord has built-in polls now: use the + button next to the message box, then Create Poll.	
				> Join the support server to complain if this removal affects you: <https://interpunct.info/support>",
				]
			`);
		expect(await run(s.general, s.owner, "ip!vote2 tabs are better"))
			.toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:<id>> The command \`ip!vote2\` has been removed as part  of inter·punct bot version 2026-12-11.

				Discord has built-in polls now: use the + button next to the message box, then Create Poll.	
				> Join the support server to complain if this removal affects you: <https://interpunct.info/support>",
				]
			`);
		expect(await run(s.general, s.owner, "ip!spyfall"))
			.toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:<id>> The command \`ip!spyfall\` has been removed as part  of inter·punct bot version 2026-12-11.

				Spyfall was removed.	
				> Join the support server to complain if this removal affects you: <https://interpunct.info/support>",
				]
			`);
	});

	it("log commands say logging was removed", async () => {
		const s = setup();
		expect(await run(s.general, s.owner, "ip!log download"))
			.toMatchInlineSnapshot(`
			[
			  "<@<user:owner>>, <:error:<id>> Logging has been removed from interpunctbot due to discord policy changes. Please disable logging on your server. If you need this functionality, please find a different bot that can provide it or ask me in the support server: <https://interpunct.info/support>",
			]
		`);
	});

	it("fun disable blocks fun commands, enable restores them", async () => {
		const s = setup();
		expect(await run(s.general, s.owner, "ip!fun disable"))
			.toMatchInlineSnapshot(`
			[
			  "<@<user:owner>>, <:success:<id>> Fun is no longer allowed on this server.",
			]
		`);
		expect(await run(s.general, s.member, "ip!tiny abc"))
			.toMatchInlineSnapshot(`
			[
			  "<@<user:member>>, <:error:<id>> Fun is not allowed on this server.",
			]
		`);
		// eval is a joke, so it's a fun command
		expect(await run(s.general, s.member, "ip!eval 1 + 1")).toEqual([
			"<@<user:member>>, <:error:<id>> Fun is not allowed on this server.",
		]);
		// suggests a random game
		const [enabled] = await run(s.general, s.owner, "ip!fun enable");
		expect(enabled).toMatch(
			/^<@<user:owner>>, <:success:<id>> Fun enabled\.\n> Try it out with `ip!\w+`$/,
		);
		expect(await run(s.general, s.member, "ip!tiny abc"))
			.toMatchInlineSnapshot(`
			[
			  "<@<user:member>>,  ᵃᵇᶜ",
			]
		`);
	});

	it("commands in DMs use the default prefix and refuse guild-only commands", async () => {
		const s = setup();
		const dm = t.discord.dmChannelFor(s.member);
		expect(await run(dm, s.member, "ip!test")).toMatchInlineSnapshot(`
			[
			  "<@<user:member>>, <:success:<id>> it works! This is the default webpage for this web server.",
			]
		`);
		expect(await run(dm, s.member, "ip!purge 5")).toMatchInlineSnapshot(`
			[
			  "<@<user:member>>, <:error:<id>> This command cannot be used in a PM",
			]
		`);
	});

	it("edits to messages are not treated as new commands", async () => {
		const s = setup();
		const msg = t.discord.userSends(s.general, s.member, "hello");
		await new Promise((r) => setTimeout(r, 100));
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
		await new Promise((r) => setTimeout(r, 500));
		expect(t.discord.callsSince(start, (c) => c.method !== "GET")).toEqual(
			[],
		);
	});

	describe("leftovers", () => {
		it("pong (10% chance to miss)", async () => {
			const s = setup();
			const [reply] = await run(s.general, s.member, "ip!pong");
			expect([
				"<@<user:member>>,  Ping!",
				"<@<user:member>>,  \\*misses\\*",
			]).toContain(reply);
		});

		it("crash / warn / eval (the eval is fake)", async () => {
			const s = setup();
			const [crash] = await run(s.general, s.member, "ip!crash");
			expect(crash.replace(/`\w+`/g, "`CODE`")).toMatchInlineSnapshot(`
				"<@<user:member>>, <:error:<id>> An internal error occured while running this command.
				For help, ask on the support server with your error code \`CODE\`
				> **Support Server**: <https://interpunct.info/support>
				> **Error Code**: \`CODE\`"
			`);
			expect(await run(s.general, s.member, "ip!warn"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:warning:<id>> warning",
				]
			`);
			expect(await run(s.general, s.member, "ip!eval 1 + 1"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>,  2",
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
				            "custom_id": "#0#dropdown",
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

		it("autodelete restrict / bypass are not implemented", async () => {
			const s = setup();
			const role = s.guild.addRole("vip");
			expect(
				await run(
					s.general,
					s.owner,
					`ip!autodelete restrict 1 <@&${role.id}>`,
				),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:<id>> Not implemented yet",
				]
			`);
			expect(
				await run(
					s.general,
					s.owner,
					`ip!autodelete bypass 1 <@&${role.id}>`,
				),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:<id>> Not implemented yet",
				]
			`);
		});

		it("log enable / disable / reset", async () => {
			const s = setup();
			expect(await run(s.general, s.owner, "ip!log enable"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:<id>> Logging has been removed from interpunctbot due to discord policy changes. Please disable logging on your server. If you need this functionality, please find a different bot that can provide it or ask me in the support server: <https://interpunct.info/support>",
				]
			`);
			expect(await run(s.general, s.owner, "ip!log disable"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:<id>> Logs are already disabled.",
				]
			`);
			expect(await run(s.general, s.owner, "ip!log reset"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:<id>> Logging is not enabled on your server",
				]
			`);
		});

		it("givetext / giveemoji without a pending prompt; postmsg was removed", async () => {
			const s = setup();
			expect(await run(s.general, s.member, "ip!givetext hello"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:<id>> A response is not needed right now. Use this command only if you are prompted.",
				]
			`);
			expect(await run(s.general, s.member, "ip!givetext"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:<id>> Usage: givetext {text}",
				]
			`);
			expect(await run(s.general, s.member, "ip!giveemoji nope"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:<id>> This command needs an emoji or an emoji id.",
				]
			`);
			expect(
				await run(
					s.general,
					s.member,
					"ip!giveemoji <:a:12345678901234567>",
				),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:<id>> A response is not needed right now. Use this command only if you are prompted.",
				]
			`);
			// postmsg (a message-creator code for a long-text prompt) was removed with the codes
			const [postmsg] = await run(s.general, s.member, "ip!postmsg");
			expect(postmsg).toContain("not found");
		});

		it("createthread was removed", async () => {
			const s = setup();
			const [reply] = await run(s.general, s.member, "ip!createthread");
			expect(reply).toContain("not found");
		});
	});
});
