// Help in Discord: /help shows slash syntax, ip!help text syntax with the server's prefix.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { layoutText } from "../harness/layout";

describe("help", () => {
	const t = useBot();

	function setup() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const member = t.discord.createUser("member");
		guild.addMember(member);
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
		return t.discord.redact(layoutText(msg.body));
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
		return t.discord.redact(layoutText(r.data));
	}

	it("ip!help purge", async () => {
		expect(await text(setup(), "ip!help purge")).toMatchInlineSnapshot(`
			"<@<user:member>>,
			### purge
			Usage\\: \`ip!purge <message count>\`
			Permissions\\: You need Manage Messages in the channel. inter·punct needs Manage Messages.
			Delete the last messages in this channel, skipping pinned ones. Pinned messages count toward the number but are kept.
			In the text form, your command message is one of them. <@<user:bot>> asks first, since deleted messages can\\'t come back\\: only you can answer, and **Don\\'t ask again** deletes them and stops the question for you in this server. Messages older than about two weeks are deleted one at a time, which is slower; <@<user:bot>> shows a progress message meanwhile. <@<user:bot>> needs Manage Messages in the channel.
			### Common problems
			- "I need the Manage Messages permission in this channel to use purge." → Give <@<user:bot>> Manage Messages in the channel.
			**you**: ip!purge 4
			**inter·punct** [BOT]: **Delete the last 4 messages in this channel?** Pinned messages are kept. Your command message is one of them. You can\\'t undo this. Then **Delete 4 messages**\\: <:success:0> Deleted 3 messages in this channel. Kept 1 pinned message.
			**you**: ip!purge 101
			**inter·punct** [BOT]: @you, <:error:0> Message limit must be between 1 and 100
			[On the website](<https://interpunct.info/help/channels/purge?syntax=text>)
			⟨select: Jump to a topic⟩
			[‹ Back] [📣 Share]"
		`);
	});

	it("ip!help purge with a custom prefix", async () => {
		// the prefix is set in /settings → General; here it is in the guild's row already
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const member = t.discord.createUser("member");
		guild.addMember(member);
		await t.bot.query("insert into guilds (id, prefix) values (?, ?)", [
			guild.id,
			"?",
		]);
		t.discord.deliverGuild(guild);
		const s = { guild, general, member };
		expect(await text(s, "?help purge")).toMatchInlineSnapshot(`
			"<@<user:member>>,
			### purge
			Usage\\: \`?purge <message count>\`
			Permissions\\: You need Manage Messages in the channel. inter·punct needs Manage Messages.
			Delete the last messages in this channel, skipping pinned ones. Pinned messages count toward the number but are kept.
			In the text form, your command message is one of them. <@<user:bot>> asks first, since deleted messages can\\'t come back\\: only you can answer, and **Don\\'t ask again** deletes them and stops the question for you in this server. Messages older than about two weeks are deleted one at a time, which is slower; <@<user:bot>> shows a progress message meanwhile. <@<user:bot>> needs Manage Messages in the channel.
			### Common problems
			- "I need the Manage Messages permission in this channel to use purge." → Give <@<user:bot>> Manage Messages in the channel.
			**you**: ?purge 4
			**inter·punct** [BOT]: **Delete the last 4 messages in this channel?** Pinned messages are kept. Your command message is one of them. You can\\'t undo this. Then **Delete 4 messages**\\: <:success:0> Deleted 3 messages in this channel. Kept 1 pinned message.
			**you**: ?purge 101
			**inter·punct** [BOT]: @you, <:error:0> Message limit must be between 1 and 100
			[On the website](<https://interpunct.info/help/channels/purge?syntax=text>)
			⟨select: Jump to a topic⟩
			[‹ Back] [📣 Share]"
		`);
	});

	it("/help command:purge", async () => {
		expect(await slash(setup(), "purge")).toMatchInlineSnapshot(`
			"### purge
			Usage\\: \`/purge count:<message count>\`
			Permissions\\: You need Manage Messages in the channel. inter·punct needs Manage Messages.
			Delete the last messages in this channel, skipping pinned ones. Pinned messages count toward the number but are kept.
			In the text form, your command message is one of them. <@<user:bot>> asks first, since deleted messages can\\'t come back\\: only you can answer, and **Don\\'t ask again** deletes them and stops the question for you in this server. Messages older than about two weeks are deleted one at a time, which is slower; <@<user:bot>> shows a progress message meanwhile. <@<user:bot>> needs Manage Messages in the channel.
			### Common problems
			- "I need the Manage Messages permission in this channel to use purge." → Give <@<user:bot>> Manage Messages in the channel.
			**you**: \`/purge count:4\`
			**inter·punct** [BOT]: **Delete the last 4 messages in this channel?** Pinned messages are kept. Your command message is one of them. You can\\'t undo this. Then **Delete 4 messages**\\: <:success:0> Deleted 3 messages in this channel. Kept 1 pinned message.
			**you**: \`/purge count:101\`
			**inter·punct** [BOT]: @you, <:error:0> Message limit must be between 1 and 100
			[On the website](<https://interpunct.info/help/channels/purge>)
			⟨select: Jump to a topic⟩
			[‹ Back] [📣 Share]"
		`);
	});

	it("/help on a moved command (ticket welcome) says where it went, as typing it does", async () => {
		// the answer mentions /ticket once the slash commands' ids are read
		await t.bot.waitForEvent({ event: "slashIdsRead" });
		expect(await slash(setup(), "ticket welcome")).toMatchInlineSnapshot(
			`"\`ip!ticket welcome\` has a new home. Tickets are set up in one place now: </ticket:<id>> has every setting, posts the button members press, and opens a test ticket."`,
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
			"<@<user:member>>, <:error:0> That help page could not be found. To see every topic, use \`ip!help\`.
			More info\\: - help: \`ip!help help help\` — Show help for a command or topic, or the list of topics. Give a command name, like \`purge\` or \`slowmode set\`, or a topic, like \`autodelete\`. With nothing, it shows the topics by category. Only you see it, and Share posts the page for everyone.
			> More Info: <https://interpunct.info/errors/help-path-not-found>"
		`);
	});

	it("ip!help finds docs paths, topics, and commands in any case", async () => {
		const s = setup();
		expect(await text(s, "ip!help /arg/word")).toMatchInlineSnapshot(`
			"<@<user:member>>,
			## Words
			Some values are one word\\: everything up to the next space.
			### Errors
			- not-found: \`ip!help /arg/word/not-found\` — I need a word here.
			More info\\: - Words: \`ip!help /arg/word\` — Give a single word with no spaces.
			[On the website](<https://interpunct.info/arg/word?syntax=text>)
			⟨select: Jump to a topic⟩
			[‹ Back] [📣 Share]"
		`);
		expect(await text(s, "ip!help log")).toMatchInlineSnapshot(`
			"<@<user:member>>,
			## Logging \\(removed\\)
			<@<user:bot>> no longer keeps a log of your server\\'s messages. Logging was removed because of changes to Discord\\'s policies. If you need a message log, use another bot.
			Questions? Ask on the support server\\: <https://interpunct.info/support>
			[On the website](<https://interpunct.info/help/log?syntax=text>)
			⟨select: Jump to a topic⟩
			[‹ Back] [📣 Share]"
		`);
		expect(await text(s, "ip!help INVITE")).toMatchInlineSnapshot(`
			"<@<user:member>>,
			### invite
			Usage\\: \`ip!invite\`
			Get the link to add inter·punct to a server.
			**you**: ip!invite
			**inter·punct** [BOT]: Invite\\: <https://interpunct.info/invite>
			[On the website](<https://interpunct.info/help/invite?syntax=text>)
			⟨select: Jump to a topic⟩
			[‹ Back] [📣 Share]"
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

	it("the getting started page has one Get help heading", async () => {
		const reply = await text(setup(), "ip!help start");
		expect(reply.split("Get help")).toHaveLength(2);
	});

	it("topic pages list their framework commands' summaries", async () => {
		const s = setup();
		// one {CmdSummary|…} line per command; "— (no help page)" when the command isn't found
		const summaries = async (topic: string) =>
			(await text(s, "ip!help " + topic))
				.split("\n")
				.filter((l) => l.startsWith("- `ip!"));
		for (const [topic, count] of [
			["emoji", 3],
			["speedrun", 6],
		] as const) {
			const lines = await summaries(topic);
			expect(lines).toHaveLength(count);
			for (const l of lines) expect(l).not.toContain("(no help page)");
		}
	});

	it("ip!help in DMs", async () => {
		const s = setup();
		const dm = t.discord.dmChannelFor(s.member);
		const start = t.discord.mark();
		t.discord.userSends(dm, s.member, "ip!help invite");
		const msg = await t.discord.waitForBotMessage(dm, { after: start });
		expect(t.discord.redact(layoutText(msg.body))).toMatchInlineSnapshot(`
			"<@<user:member>>,
			### invite
			Usage\\: \`invite\`
			Get the link to add inter·punct to a server.
			**you**: invite
			**inter·punct** [BOT]: Invite\\: <https://interpunct.info/invite>
			[On the website](<https://interpunct.info/help/invite?syntax=text>)
			⟨select: Jump to a topic⟩
			[‹ Back] [📣 Share]"
		`);
	});

	it("/help command:nonsense", async () => {
		expect(await slash(setup(), "nonsense")).toMatchInlineSnapshot(`
			"<:error:0> That help page could not be found. To see every topic, use \`/help\`.
			More info\\: - help: \`/help command:help help\` — Show help for a command or topic, or the list of topics. Give a command name, like \`purge\` or \`slowmode set\`, or a topic, like \`autodelete\`. With nothing, it shows the topics by category. Only you see it, and Share posts the page for everyone.
			> More Info: <https://interpunct.info/errors/help-path-not-found>"
		`);
	});

	it("/help shows a subcommand's slash form", async () => {
		expect(await slash(setup(), "slowmode set")).toMatchInlineSnapshot(`
			"### slowmode set
			Usage\\: \`/slowmode set channel:<channel> duration:<duration>\`
			Permissions\\: You need Manage Channels.
			Set a channel\\'s slowmode to any time up to 6 hours, like 5s or 45m. Set it to 0s to turn slowmode off.
			Discord\\'s menu only offers a few values; this takes any time, rounded up to whole seconds. It works on text channels only. <@<user:bot>> needs Manage Channels.
			### Common problems
			- "Slowmode can only be set on text channels." → Pick a text channel \\(not announcement, voice or forum\\).
			**you**: \`/slowmode set channel:#other duration:45 minutes\`
			**inter·punct** [BOT]: @you, <:success:0> Slowmode for #other set to 45 minutes.
			**you**: \`/slowmode set channel:#other duration:1500ms\`
			**inter·punct** [BOT]: @you, <:success:0> Slowmode for #other set to 2 seconds.
			[On the website](<https://interpunct.info/help/channels/slowmode/set>)
			⟨select: Jump to a topic⟩
			[‹ Back] [📣 Share]"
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
});
