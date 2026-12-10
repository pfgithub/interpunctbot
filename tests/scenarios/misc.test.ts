import { describe, expect, it } from "vitest";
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

	async function run(channel: ReturnType<typeof setup>["general"], user: any, cmd: string, settle = 150) {
		const start = t.discord.mark();
		t.discord.userSends(channel, user, cmd);
		await t.discord.waitForBotMessage(channel, { after: start });
		await new Promise(r => setTimeout(r, settle));
		return t.discord.callsSince(start, c => c.route === POST_MSG && c.params.channel_id === channel.id)
			.map(c => t.discord.redact(c.body.content ?? "") + (c.body.embeds?.length ? " [embed]" : "") + (c.body.components?.length ? " [components]" : ""));
	}

	it("ping (10% chance to miss)", async () => {
		const s = setup();
		const [reply] = await run(s.general, s.member, "ip!ping");
		expect(["<@<user:member>>,  Pong!", "<@<user:member>>,  \\*misses\\*"]).toContain(reply);
	});

	it("help (top level)", async () => {
		const s = setup();
		expect(await run(s.general, s.member, "ip!help")).toMatchSnapshot();
	});

	it("help for a command", async () => {
		const s = setup();
		expect(await run(s.general, s.member, "ip!help purge")).toMatchSnapshot();
	});

	it("about / invite", async () => {
		const s = setup();
		expect(await run(s.general, s.member, "ip!about")).toMatchSnapshot();
		expect(await run(s.general, s.member, "ip!invite")).toMatchInlineSnapshot(`
			[
			  "<@<user:member>>,  Invite: <https://interpunct.info/invite>",
			]
		`);
	});

	it("deprecated commands point to their replacement", async () => {
		const s = setup();
		expect(await run(s.general, s.owner, "ip!settings prefix")).toMatchInlineSnapshot(`
			[
			  "<@<user:owner>>, <:error:<id>> \`settings prefix\` has been renamed to \`set prefix [new prefix]\` as part of Interpunct Bot 3.0. See \`help\` for more information. Join the support server in \`about\` if you have any issues.",
			]
		`);
		expect(await run(s.general, s.owner, "ip!spacechannels")).toMatchInlineSnapshot(`
			[
			  "<@<user:owner>>, <:error:<id>> \`spaceChannels\` has been renamed to \`channels spacing\` as part of Interpunct Bot 2.0. See \`help\` for more information. Join the support server in \`about\` if you have any issues.",
			]
		`);
	});

	it("removed commands explain why", async () => {
		const s = setup();
		expect(await run(s.general, s.owner, "ip!channels spacing")).toMatchInlineSnapshot(`
			[
			  "<@<user:owner>>, <:error:<id>> The command \`ip!channels spacing\` has been removed as part  of inter·punct bot version 3.0.

			Unfortunately, discord has removed the ability for bots to put spaces in channel names.	
			> Join the support server to complain if this removal affects you: <https://interpunct.info/support>",
			]
		`);
		expect(await run(s.general, s.owner, "ip!settings permreplacements")).toMatchInlineSnapshot(`
			[
			  "<@<user:owner>>, <:error:<id>> The command \`ip!settings permreplacements\` has been removed as part  of inter·punct bot version 3.0.

			Permreplacements were never tested and probably didn't work.	
			> Join the support server to complain if this removal affects you: <https://interpunct.info/support>",
			]
		`);
	});

	it("log commands say logging was removed", async () => {
		const s = setup();
		expect(await run(s.general, s.owner, "ip!log download")).toMatchInlineSnapshot(`
			[
			  "<@<user:owner>>, <:error:<id>> Logging has been removed from interpunctbot due to discord policy changes. Please disable logging on your server. If you need this functionality, please find a different bot that can provide it or ask me in the support server: <https://interpunct.info/support>",
			]
		`);
	});

	it("fun disable blocks fun commands, enable restores them", async () => {
		const s = setup();
		expect(await run(s.general, s.owner, "ip!fun disable")).toMatchInlineSnapshot(`
			[
			  "<@<user:owner>>, <:success:<id>> Fun is no longer allowed on this server.",
			]
		`);
		expect(await run(s.general, s.member, "ip!tiny abc")).toMatchInlineSnapshot(`
			[
			  "<@<user:member>>, <:error:<id>> Fun is not allowed on this server.",
			]
		`);
		// suggests a random game
		const [enabled] = await run(s.general, s.owner, "ip!fun enable");
		expect(enabled).toMatch(/^<@<user:owner>>, <:success:<id>> Fun enabled\.\n> Try it out with `ip!\w+`$/);
		expect(await run(s.general, s.member, "ip!tiny abc")).toMatchInlineSnapshot(`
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
		await new Promise(r => setTimeout(r, 100));
		const start = t.discord.mark();
		msg.content = "ip!test";
		t.discord.dispatch("MESSAGE_UPDATE", { id: msg.id, channel_id: msg.channel_id, guild_id: msg.guild_id, content: "ip!test", author: msg.author, edited_timestamp: new Date().toISOString() });
		await new Promise(r => setTimeout(r, 500));
		expect(t.discord.callsSince(start, c => c.method !== "GET")).toEqual([]);
	});
});
