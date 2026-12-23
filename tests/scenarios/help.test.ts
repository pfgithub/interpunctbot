// Help in Discord: /help shows slash syntax, ip!help text syntax with the server's prefix.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { layoutText } from "../harness/layout";
import { allComponents, COMPONENT, type Component } from "../../sim/flow/view";
import { dumpDocs } from "../harness/gen-docs/pages";

/** A help panel's text (layoutText), then the labels of its closed parts. */
function helpText(body: { content?: string; components?: Component[] }) {
	const labels = allComponents(body.components ?? [])
		.filter((c) => c.type === COMPONENT.COLLAPSIBLE)
		.flatMap((c) => (c.items ?? []).map((i) => i.label ?? ""));
	return [
		layoutText(body),
		...(labels.length ? [`[parts: ${labels.join(" / ")}]`] : []),
	].join("\n");
}

describe("help", () => {
	const t = useBot();

	function setup() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const member = guild.addUser("member");
		t.discord.deliverGuild(guild);
		return { guild, general, member };
	}

	async function text(
		s: ReturnType<typeof setup>,
		content: string,
		user = s.member,
	): Promise<string> {
		const start = t.discord.mark();
		t.discord.userSends(s.general, user, content);
		const msg = await t.discord.waitForBotMessage(s.general, {
			after: start,
		});
		return t.discord.redact(helpText(msg.body));
	}

	async function slash(
		s: ReturnType<typeof setup>,
		command?: string,
	): Promise<string> {
		const ix = t.discord.slashCommand(
			s.general,
			s.member,
			"help",
			command ? [{ type: 3, name: "command", value: command }] : [],
		);
		const r = await t.discord.waitForInteractionResponse(ix);
		return t.discord.redact(helpText(r.data));
	}

	it("ip!help purge", async () => {
		expect(await text(setup(), "ip!help purge")).toMatchInlineSnapshot(`
			"### purge
			Usage: \`ip!purge <message count> [member] [bots] [contains text]\`
			Permissions: You need Manage Messages in the channel. inter·punct needs Manage Messages.
			Delete the last messages in this channel, skipping pinned ones. Filter by member, bots or text.
			In the text form, your command message is one of them. <@<user:bot>> asks first, since deleted messages can't come back. It says whose messages go and when the oldest was sent. Only you can answer, and **Don't ask again** deletes them and stops the question for you in this server. Pinned messages count toward the number but are kept.
			To delete only some of the last messages, add filters: a member, **bots** (messages from bots and webhooks), or **contains** and a text (in any case, at most 25 characters). Only messages that match every filter go, and the question lists the filters. Messages older than about two weeks are deleted one at a time, which is slower, and the answer counts them meanwhile, then says what was deleted. In the text form, that answer goes after a few seconds. <@<user:bot>> needs Manage Messages in the channel.
			To delete a message and every one after it without counting them, right-click (or tap and hold) the first one and choose Apps → Delete from here down.
			- "inter·punct needs the **Manage Messages** permission in this channel" → Give <@<user:bot>> Manage Messages in the channel.
			- "That message is more than 100 messages up" → Delete from a message further down, then again.
			**you**: ip!purge 4
			**you**: ip!purge 101
			**you**: ip!purge 50 bots
			**you**: ip!purge 20 @Alice contains discord.gg
			[On the website](<https://interpunct.info/help/channels/purge?syntax=text>)
			⟨select: Jump to a topic⟩
			[‹ Back] [📣 Share]
			[parts: Common problems / Examples]"
		`);
	});

	it("ip!help purge with a custom prefix", async () => {
		// the prefix is set in /settings → General; here it is in the guild's row already
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const member = guild.addUser("member");
		await t.bot.query("insert into guilds (id, prefix) values (?, ?)", [
			guild.id,
			"?",
		]);
		t.discord.deliverGuild(guild);
		const s = { guild, general, member };
		expect(await text(s, "?help purge")).toMatchInlineSnapshot(`
			"### purge
			Usage: \`?purge <message count> [member] [bots] [contains text]\`
			Permissions: You need Manage Messages in the channel. inter·punct needs Manage Messages.
			Delete the last messages in this channel, skipping pinned ones. Filter by member, bots or text.
			In the text form, your command message is one of them. <@<user:bot>> asks first, since deleted messages can't come back. It says whose messages go and when the oldest was sent. Only you can answer, and **Don't ask again** deletes them and stops the question for you in this server. Pinned messages count toward the number but are kept.
			To delete only some of the last messages, add filters: a member, **bots** (messages from bots and webhooks), or **contains** and a text (in any case, at most 25 characters). Only messages that match every filter go, and the question lists the filters. Messages older than about two weeks are deleted one at a time, which is slower, and the answer counts them meanwhile, then says what was deleted. In the text form, that answer goes after a few seconds. <@<user:bot>> needs Manage Messages in the channel.
			To delete a message and every one after it without counting them, right-click (or tap and hold) the first one and choose Apps → Delete from here down.
			- "inter·punct needs the **Manage Messages** permission in this channel" → Give <@<user:bot>> Manage Messages in the channel.
			- "That message is more than 100 messages up" → Delete from a message further down, then again.
			**you**: ?purge 4
			**you**: ?purge 101
			**you**: ?purge 50 bots
			**you**: ?purge 20 @Alice contains discord.gg
			[On the website](<https://interpunct.info/help/channels/purge?syntax=text>)
			⟨select: Jump to a topic⟩
			[‹ Back] [📣 Share]
			[parts: Common problems / Examples]"
		`);
	});

	it("/help command:purge", async () => {
		expect(await slash(setup(), "purge")).toMatchInlineSnapshot(`
			"### purge
			Usage: \`/purge count:<message count> user:[member] bots:[bots] contains:[contains text]\`
			Permissions: You need Manage Messages in the channel. inter·punct needs Manage Messages.
			Delete the last messages in this channel, skipping pinned ones. Filter by member, bots or text.
			In the text form, your command message is one of them. <@<user:bot>> asks first, since deleted messages can't come back. It says whose messages go and when the oldest was sent. Only you can answer, and **Don't ask again** deletes them and stops the question for you in this server. Pinned messages count toward the number but are kept.
			To delete only some of the last messages, add filters: a member, **bots** (messages from bots and webhooks), or **contains** and a text (in any case, at most 25 characters). Only messages that match every filter go, and the question lists the filters. Messages older than about two weeks are deleted one at a time, which is slower, and the answer counts them meanwhile, then says what was deleted. In the text form, that answer goes after a few seconds. <@<user:bot>> needs Manage Messages in the channel.
			To delete a message and every one after it without counting them, right-click (or tap and hold) the first one and choose Apps → Delete from here down.
			- "inter·punct needs the **Manage Messages** permission in this channel" → Give <@<user:bot>> Manage Messages in the channel.
			- "That message is more than 100 messages up" → Delete from a message further down, then again.
			**you**: \`/purge count:4\`
			**you**: \`/purge count:101\`
			**you**: \`/purge count:50 bots:True\`
			**you**: \`/purge count:20 user:@Alice contains:discord.gg\`
			[On the website](<https://interpunct.info/help/channels/purge>)
			⟨select: Jump to a topic⟩
			[‹ Back] [📣 Share]
			[parts: Common problems / Examples]"
		`);
	});

	it("/help takes a command as it's typed: /purge, ip!purge, and the server's prefix", async () => {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const member = guild.addUser("member");
		await t.bot.query("insert into guilds (id, prefix) values (?, ?)", [
			guild.id,
			"pls ",
		]);
		t.discord.deliverGuild(guild);
		const s = { guild, general, member };
		const purge = await slash(s, "purge");
		expect(purge.split("\n")[0]).toBe("### purge");
		expect(await slash(s, "/purge")).toBe(purge);
		expect(await slash(s, "ip!purge")).toBe(purge);
		expect(await slash(s, "IP!Purge")).toBe(purge);
		expect(await slash(s, "pls purge")).toBe(purge);
		expect((await text(s, "pls help /purge")).split("\n")[0]).toBe(
			"### purge",
		);
	});

	it("/help on a moved command (ticket welcome) says where it went, as typing it does", async () => {
		// the answer mentions /ticket once the slash commands' ids are read
		await t.bot.waitForEvent({ event: "slashIdsRead" });
		expect(await slash(setup(), "ticket welcome")).toMatchInlineSnapshot(
			`
			"\`ip!ticket welcome\` has a new home. Tickets are set up in one place now: </ticket:<id>> has every setting, posts the button members press, and opens a test ticket.
			[🎫 Open Tickets]"
		`,
		);
	});

	it("/help (the overview)", async () => {
		expect(await slash(setup())).toMatchInlineSnapshot(`
			"## inter·punct help
			inter·punct helps you run a Discord server: tickets, autodelete rules, role buttons, welcome messages, and games for your members. Pick a topic, or type </help:<id>> and a command's name.
			⚙️ **Set up**
			-# Add inter·punct, give it what it needs, and choose how it works on your server.
			🎫 **Tickets**
			-# Private channels where a member talks to your staff.
			🎲 **Games and fun**
			-# Games your members play with buttons, and small commands.
			-# Topics for server staff are left out, as you can't use them here. The website lists every topic.
			[On the website](<https://interpunct.info/help>)
			[Browse]
			[Browse]
			[Browse]
			⟨select: Jump to a topic⟩
			[📣 Share]"
		`);
	});

	it("ip!help for an unknown page", async () => {
		expect(await text(setup(), "ip!help nonsense")).toMatchInlineSnapshot(`
			"There's no help page for \`nonsense\`.
			## inter·punct help
			inter·punct helps you run a Discord server: tickets, autodelete rules, role buttons, welcome messages, and games for your members. Pick a topic, or type </help:<id>> and a command's name.
			⚙️ **Set up**
			-# Add inter·punct, give it what it needs, and choose how it works on your server.
			🎫 **Tickets**
			-# Private channels where a member talks to your staff.
			🎲 **Games and fun**
			-# Games your members play with buttons, and small commands.
			-# Topics for server staff are left out, as you can't use them here. The website lists every topic.
			[On the website](<https://interpunct.info/help>)
			[Browse]
			[Browse]
			[Browse]
			⟨select: Jump to a topic⟩
			[📣 Share]"
		`);
	});

	it("help for what has no page opens the topics under the closest pages", async () => {
		expect(await slash(setup(), "slowmod")).toMatchInlineSnapshot(`
			"There's no help page for \`slowmod\`. These are the closest.
			**slowmode**
			-# Set the slowmode of this channel or another to any time up to 6 hours, like 5s or 45m.
			**help**
			-# Show help for a command or topic, or the list of topics. Give a command name, like \`purge\` or \`slowmode\`, or a topic, like \`autodelete\`. With nothing, it shows the topics by category. Only you see it, and Share posts the page for everyone.
			## inter·punct help
			inter·punct helps you run a Discord server: tickets, autodelete rules, role buttons, welcome messages, and games for your members. Pick a topic, or type </help:<id>> and a command's name.
			⚙️ **Set up**
			-# Add inter·punct, give it what it needs, and choose how it works on your server.
			🎫 **Tickets**
			-# Private channels where a member talks to your staff.
			🎲 **Games and fun**
			-# Games your members play with buttons, and small commands.
			-# Topics for server staff are left out, as you can't use them here. The website lists every topic.
			[Details]
			[Details]
			[On the website](<https://interpunct.info/help>)
			[Browse]
			[Browse]
			[Browse]
			⟨select: Jump to a topic⟩
			[📣 Share]"
		`);
	});

	it("an error page is titled by its error, and links to its page with Details", async () => {
		expect(await text(setup(), "ip!help /arg/enum/not-found"))
			.toMatchInlineSnapshot(`
			"## That isn't one of the options here. The command's usage lists them.
			More info:
			- **Choices** — Pick one of a command's listed options.
			[On the website](<https://interpunct.info/arg/enum/not-found?syntax=text>)
			[Details]
			⟨select: Jump to a topic⟩
			[‹ Back] [📣 Share]"
		`);
	});

	it("a tutorial's screenshots are pictures with alt text", async () => {
		const s = setup();
		const ix = t.discord.slashCommand(s.general, s.member, "help", [
			{ type: 3, name: "command", value: "/help/tutorial/cube" },
		]);
		const r = await t.discord.waitForInteractionResponse(ix);
		const media = allComponents(r.data.components ?? [])
			.filter((c) => c.type === COMPONENT.MEDIA_GALLERY)
			.flatMap((c) => c.items ?? [])
			.map((i) => [i.media?.url, i.description]);
		expect(media).toHaveLength(7);
		expect(media[0]).toEqual([
			"https://i.imgur.com/HXoUOPN.png",
			"A rendered white cube on a grey floor",
		]);
		expect(layoutText(r.data)).not.toContain("screenshot:");
	});

	it("a help page typed as a command opens it in the help panel", async () => {
		const s = setup();
		expect(await text(s, "ip!customcommands")).toBe(
			await text(s, "ip!help customcommands"),
		);
	});

	it("ip!help finds docs paths, topics, and commands in any case", async () => {
		const s = setup();
		expect(await text(s, "ip!help /arg/word")).toMatchInlineSnapshot(`
			"## Words
			Some values are one word: everything up to the next space.
			- This needs a value, written as one word with no spaces.
			- That isn't a value this command takes here. The command's page says what goes there.
			[On the website](<https://interpunct.info/arg/word?syntax=text>)
			[Details]
			[Details]
			⟨select: Jump to a topic⟩
			[‹ Back] [📣 Share]
			[parts: Errors]"
		`);
		expect(await text(s, "ip!help log")).toMatchInlineSnapshot(`
			"## Logging (removed)
			<@<user:bot>> no longer keeps a log of your server's messages. Logging was removed because of changes to Discord's policies. If you need a message log, use another bot.
			Questions? Ask on the support server: <https://interpunct.info/support>
			[On the website](<https://interpunct.info/help/log?syntax=text>)
			⟨select: Jump to a topic⟩
			[‹ Back] [📣 Share]"
		`);
		expect(await text(s, "ip!help INVITE")).toMatchInlineSnapshot(`
			"### invite
			Usage: \`ip!invite\`
			Get the link to add inter·punct to a server.
			**you**: ip!invite
			[On the website](<https://interpunct.info/help/invite?syntax=text>)
			⟨select: Jump to a topic⟩
			[‹ Back] [📣 Share]
			[parts: Examples]"
		`);
	});

	it("a hidden page (a debug command's) has no website link", async () => {
		const s = setup();
		const reply = await text(s, "ip!help warn");
		expect(reply).toContain("warn");
		expect(reply).not.toContain("interpunct.info");
	});

	it("help on a removed command answers as typing it does", async () => {
		const s = setup();
		expect(await text(s, "ip!help vote")).toBe(await text(s, "ip!vote"));
	});

	it("{Emoji|warning} shows the warning emoji", async () => {
		const s = setup();
		const start = t.discord.mark();
		t.discord.userSends(s.general, s.member, "ip!help warn");
		const msg = await t.discord.waitForBotMessage(s.general, {
			after: start,
		});
		// the bot's own (application) emoji; its id is 0 where emojis aren't loaded
		expect(layoutText(msg.body)).toContain("<:warning:0> warn");
	});

	it("the getting started page has one Get help part", async () => {
		const reply = await text(setup(), "ip!help start");
		expect(reply.split("Get help")).toHaveLength(2);
		expect(reply).toMatch(/\[parts: .*Get help/);
	});

	it("topic pages list their framework commands' summaries", async () => {
		const s = setup();
		// one {CmdSummary|…} line per command
		const summaries = async (topic: string) =>
			(await text(s, "ip!help " + topic))
				.split("\n")
				.filter((l) => l.startsWith("- `ip!"));
		for (const [topic, count] of [
			["emoji", 1],
			["speedrun", 5],
		] as const) {
			const lines = await summaries(topic);
			expect(lines).toHaveLength(count);
		}
	});

	it("ip!help in DMs", async () => {
		const s = setup();
		const dm = t.discord.dmChannelFor(s.member);
		const start = t.discord.mark();
		t.discord.userSends(dm, s.member, "ip!help invite");
		const msg = await t.discord.waitForBotMessage(dm, { after: start });
		expect(t.discord.redact(helpText(msg.body))).toMatchInlineSnapshot(`
			"### invite
			Usage: \`invite\`
			Get the link to add inter·punct to a server.
			**you**: invite
			[On the website](<https://interpunct.info/help/invite?syntax=text>)
			⟨select: Jump to a topic⟩
			[‹ Back] [📣 Share]
			[parts: Examples]"
		`);
	});

	it("/help command:nonsense", async () => {
		expect(await slash(setup(), "nonsense")).toMatchInlineSnapshot(`
			"There's no help page for \`nonsense\`.
			## inter·punct help
			inter·punct helps you run a Discord server: tickets, autodelete rules, role buttons, welcome messages, and games for your members. Pick a topic, or type </help:<id>> and a command's name.
			⚙️ **Set up**
			-# Add inter·punct, give it what it needs, and choose how it works on your server.
			🎫 **Tickets**
			-# Private channels where a member talks to your staff.
			🎲 **Games and fun**
			-# Games your members play with buttons, and small commands.
			-# Topics for server staff are left out, as you can't use them here. The website lists every topic.
			[On the website](<https://interpunct.info/help>)
			[Browse]
			[Browse]
			[Browse]
			⟨select: Jump to a topic⟩
			[📣 Share]"
		`);
	});

	it("/help suggests pages as the command is typed: each one's title and summary", async () => {
		const s = setup();
		const start = t.discord.mark();
		t.discord.autocomplete(s.general, s.member, "help", [
			{ type: 3, name: "command", value: "logging", focused: true },
		]);
		const call = await t.discord.waitForCall(
			(c) =>
				c.route === "POST /interactions/:interaction/:token/callback",
			{ after: start },
		);
		const choices = call.body.data.choices as {
			name: string;
			value: string;
		}[];
		expect(choices[0]).toMatchInlineSnapshot(`
			{
			  "name": "Logging (removed): Message logging was removed from inter·punct.",
			  "value": "/help/log",
			}
		`);
	});

	it("/help shows a subcommand's slash form", async () => {
		expect(await slash(setup(), "speedrun wr")).toMatchInlineSnapshot(`
			"### speedrun wr
			Usage: \`/speedrun wr category:[category]\`
			Show the world record in the server's speedrun.com game, with its leaderboard and rules.
			Shows the run in first place: time, runner, category and the runner's comment, linked to speedrun.com. Without a category, it uses the server's default category. The slash form suggests the categories as you type. Press Leaderboard for the top runs, or Rules for the category's rules, and pick another category in its menu for that category's record. Only you see those.
			**you**: \`/speedrun wr\`
			**you**: \`/speedrun wr category:chapter 1\`
			[On the website](<https://interpunct.info/help/speedrun/wr>)
			⟨select: Jump to a topic⟩
			[‹ Back] [📣 Share]
			[parts: Examples]"
		`);
	});

	it("/help ticket setup shows the ticket setup page", async () => {
		// /ticket setup is gone (the /ticket panel sets tickets up); its guide is a help page
		const page = await slash(setup(), "ticket setup");
		expect(page.split("\n")[0]).toMatchInlineSnapshot(`"## Ticket setup"`);
		expect(page).toContain(
			"[On the website](<https://interpunct.info/help/ticket/setup>)",
		);
	});

	it("every docs page answers ip!help and /help with its page", async () => {
		const s = setup();
		const unknown = [
			await text(s, "ip!help nonsense"),
			await slash(s, "nonsense"),
		];
		const failed: string[] = [];
		for (const page of dumpDocs().pages) {
			const asText = await text(s, `ip!help ${page.path}`);
			const asSlash = await slash(s, page.path);
			if (asText === unknown[0] || asSlash === unknown[1])
				failed.push(page.path);
		}
		expect(failed).toEqual([]);
	}, 120_000);
});
