import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";

// Help in Discord: /help shows slash syntax, ip!help text syntax with the server's prefix
// (plans/modernization.md, Phase 5 "Slash first").
describe("help", () => {
	const t = useBot();

	function setup() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const member = t.discord.makeUser("member");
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
		return t.discord.redact(msg.body.content);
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
		return t.discord.redact(r.data.content);
	}

	it("ip!help purge", async () => {
		expect(await text(setup(), "ip!help purge")).toMatchInlineSnapshot(`
			"<@<user:member>>,  == **purge** ==
			Usage\\: \`ip!purge <message count>\`
			Permissions\\: You need Manage Messages in the channel.

			Delete the last messages in this channel, skipping pinned ones. Pinned messages count toward the number but are kept.

			In the text form, your command message is one of them. Messages older than about two weeks are deleted one at a time, which is slower; <@<user:bot>> shows a progress message meanwhile. <@<user:bot>> needs Manage Messages in the channel.

			== **Common problems** ==
			- "…does not have some of the permissions it needs to run this command" → Give <@<user:bot>> Manage Messages in the channel.

			**you**: ip!purge 4
			**inter·punct** [BOT]: @you, <:success:<id>> Succesfully deleted 3 messages. \\(Skipped 1 pinned messages\\)

			**you**: ip!purge 101
			**inter·punct** [BOT]: @you, <:failure:<id>> Message limit must be between 1 and 100

			**Full Help**: <https://interpunct.info/help/channels/purge?syntax=text>"
		`);
	});

	it("ip!help purge with a custom prefix", async () => {
		const s = setup();
		await text(s, "ip!set prefix ?", s.guild.owner);
		expect(await text(s, "?help purge")).toMatchInlineSnapshot(`
			"<@<user:member>>,  == **purge** ==
			Usage\\: \`?purge <message count>\`
			Permissions\\: You need Manage Messages in the channel.

			Delete the last messages in this channel, skipping pinned ones. Pinned messages count toward the number but are kept.

			In the text form, your command message is one of them. Messages older than about two weeks are deleted one at a time, which is slower; <@<user:bot>> shows a progress message meanwhile. <@<user:bot>> needs Manage Messages in the channel.

			== **Common problems** ==
			- "…does not have some of the permissions it needs to run this command" → Give <@<user:bot>> Manage Messages in the channel.

			**you**: ?purge 4
			**inter·punct** [BOT]: @you, <:success:<id>> Succesfully deleted 3 messages. \\(Skipped 1 pinned messages\\)

			**you**: ?purge 101
			**inter·punct** [BOT]: @you, <:failure:<id>> Message limit must be between 1 and 100

			**Full Help**: <https://interpunct.info/help/channels/purge?syntax=text>"
		`);
	});

	it("/help command:purge", async () => {
		expect(await slash(setup(), "purge")).toMatchInlineSnapshot(`
			"== **purge** ==
			Usage\\: \`/purge count:<message count>\`
			Permissions\\: You need Manage Messages in the channel.

			Delete the last messages in this channel, skipping pinned ones. Pinned messages count toward the number but are kept.

			In the text form, your command message is one of them. Messages older than about two weeks are deleted one at a time, which is slower; <@<user:bot>> shows a progress message meanwhile. <@<user:bot>> needs Manage Messages in the channel.

			== **Common problems** ==
			- "…does not have some of the permissions it needs to run this command" → Give <@<user:bot>> Manage Messages in the channel.

			**you**: \`/purge count:4\`
			**inter·punct** [BOT]: @you, <:success:<id>> Succesfully deleted 3 messages. \\(Skipped 1 pinned messages\\)

			**you**: \`/purge count:101\`
			**inter·punct** [BOT]: @you, <:failure:<id>> Message limit must be between 1 and 100

			**Full Help**: <https://interpunct.info/help/channels/purge>"
		`);
	});

	it("/help command:ticket welcome", async () => {
		expect(await slash(setup(), "ticket welcome")).toMatchInlineSnapshot(`
			"== **ticket welcome** ==
			Usage\\: \`/ticket welcome message:[message]\`
			Permissions\\: You need Manage Server, or the bot manager role.

			Set the message sent at the top of every new ticket.

			<@<user:bot>> sends a mention of the member who opened the ticket, then this message. In the message, \`{Mention}\` mentions them and \`{Name}\` is their username. If transcripts are on, the message adds that messages in the ticket are logged. Leave the message empty to remove it; tickets then say no welcome message has been set.

			Roles in the message are pinged only if they\\'re mentionable or you have Mention Everyone. @everyone and @here need Mention Everyone.

			**you**: \`/ticket welcome message:Please describe your request.\`
			**inter·punct** [BOT]: <:success:<id>> Success! Ticket welcome message set. \\(then the next setup step\\)

			**you**: \`/ticket welcome\`
			**inter·punct** [BOT]: <:success:<id>> Success! Ticket welcome message removed. \\(then the next setup step\\)

			**Full Help**: <https://interpunct.info/help/ticket/welcome>"
		`);
	});

	it("/help (the overview)", async () => {
		expect(await slash(setup())).toMatchInlineSnapshot(`
			"==== **inter·punct help** ====
			<@<user:bot>> helps you run a Discord server\\: tickets, autodelete rules, role buttons, welcome messages, and games for your members. Just added <@<user:bot>>? Start with \`/help command:start\`.

			== **Set up your server** ==
			- \`/help command:configuration\`\\: the text command prefix, who can manage <@<user:bot>>, who sees error messages, turning fun commands off
			- \`/help command:messages\`\\: post a message when someone joins or leaves
			- \`/help command:ticket\`\\: let members open a private channel to talk to your staff
			- \`/help command:buttons\`\\: buttons that give members a role, and panels of buttons
			- \`/help command:quickrank\`\\: let moderators give a set of roles with one command or reaction
			- \`/help command:customcommands\`\\: your own commands that reply with a message or a random quote
			- \`/help command:speedrun\`\\: show a game\\'s speedrun.com records and rules

			== **Moderate** ==
			- \`/help command:autodelete\`\\: delete messages automatically, by channel, user, role or prefix
			- \`/help command:channels\`\\: purge messages, set any slowmode, send to several channels, keep a message at the bottom
			- \`/help command:administration\`\\: purge, and autoban members whose names contain certain words
			- \`/help command:emoji\`\\: limit an emoji to members with certain roles

			== **Have fun** ==
			- \`/help command:games\`\\: tic tac toe, connect 4, checkers, trivia and other games to play with buttons
			- \`/help command:fun\`\\: reminders, minesweeper and other small commands

			**Full Help**: <https://interpunct.info/help>"
		`);
	});

	it("ip!help for an unknown page", async () => {
		expect(await text(setup(), "ip!help nonsense")).toMatchInlineSnapshot(`
			"<@<user:member>>, <:error:<id>> That help page could not be found. To see every topic, use \`ip!help\`.

			More info\\: - help: \`ip!help help help\` — Show help for a command or topic, or the list of topics. Give a command name, like \`purge\` or \`ticket welcome\`, or a topic, like \`autodelete\`. With nothing, it shows the list of topics.

			> More Info: <https://interpunct.info/errors/help-path-not-found>"
		`);
	});

	it("ip!help finds docs paths, topics, and commands in any case", async () => {
		const s = setup();
		expect(await text(s, "ip!help /arg/word")).toMatchInlineSnapshot(`
			"<@<user:member>>,  ==== **Words** ====
			Some values are one word\\: everything up to the next space.

			== **Errors** ==
			- not-found: \`ip!help /arg/word/not-found\` — I need a word here.

			More info\\: - Words: \`ip!help /arg/word\` — Give a single word with no spaces.

			**Full Help**: <https://interpunct.info/arg/word?syntax=text>"
		`);
		expect(await text(s, "ip!help log")).toMatchInlineSnapshot(`
			"<@<user:member>>,  ==== **Logging \\(removed\\)** ====
			<@<user:bot>> no longer keeps a log of your server\\'s messages. Logging was removed because of changes to Discord\\'s policies. If you need a message log, use another bot.

			Questions? Ask on the support server\\: <https://interpunct.info/support>

			**Full Help**: <https://interpunct.info/help/log?syntax=text>"
		`);
		expect(await text(s, "ip!help INVITE")).toMatchInlineSnapshot(`
			"<@<user:member>>,  == **invite** ==
			Usage\\: \`ip!invite\`

			Get the link to add inter·punct to a server.

			**you**: ip!invite
			**inter·punct** [BOT]: Invite\\: <https://interpunct.info/invite>

			**Full Help**: <https://interpunct.info/help/invite?syntax=text>"
		`);
	});

	it("a hidden page (removed notice, debug command) has no website link", async () => {
		const s = setup();
		const reply = await text(s, "ip!help vote");
		expect(reply).toContain("removed");
		expect(reply).not.toContain("interpunct.info");
	});

	it("{Emoji|warning} shows the warning emoji", async () => {
		const s = setup();
		const start = t.discord.mark();
		t.discord.userSends(s.general, s.member, "ip!help warn");
		const msg = await t.discord.waitForBotMessage(s.general, {
			after: start,
		});
		expect(msg.body.content).toContain(
			"<:warning:508842207089000468> warn",
		);
	});

	it("the getting started page has one Get help heading", async () => {
		const reply = await text(setup(), "ip!help start");
		expect(reply.split("Get help")).toHaveLength(2);
	});

	it("topic pages list their framework commands' summaries", async () => {
		const s = setup();
		// one {CmdSummary|…} line per command; "— Error :(" when the command isn't found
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
			for (const l of lines) expect(l).not.toContain("Error :(");
		}
	});

	it("ip!help in DMs", async () => {
		const s = setup();
		const dm = t.discord.dmChannelFor(s.member);
		const start = t.discord.mark();
		t.discord.userSends(dm, s.member, "ip!help invite");
		const msg = await t.discord.waitForBotMessage(dm, { after: start });
		expect(t.discord.redact(msg.body.content)).toMatchInlineSnapshot(`
			"<@<user:member>>,  == **invite** ==
			Usage\\: \`invite\`

			Get the link to add inter·punct to a server.

			**you**: invite
			**inter·punct** [BOT]: Invite\\: <https://interpunct.info/invite>

			**Full Help**: <https://interpunct.info/help/invite?syntax=text>"
		`);
	});

	it("/help command:nonsense", async () => {
		expect(await slash(setup(), "nonsense")).toMatchInlineSnapshot(`
			"<:error:<id>> That help page could not be found. To see every topic, use \`/help\`.

			More info\\: - help: \`/help command:help help\` — Show help for a command or topic, or the list of topics. Give a command name, like \`purge\` or \`ticket welcome\`, or a topic, like \`autodelete\`. With nothing, it shows the list of topics.

			> More Info: <https://interpunct.info/errors/help-path-not-found>"
		`);
	});

	it("/help shows a subcommand's slash form", async () => {
		expect(await slash(setup(), "set prefix")).toMatchInlineSnapshot(`
			"== **set prefix** ==
			Usage\\: \`/set prefix to:<prefix>\`
			Permissions\\: You need Manage Server, or the bot manager role.

			Change the prefix for text commands on this server.

			The default is \`ip!\`. A prefix can contain spaces; spaces at the start and end are removed. Mentioning <@<user:bot>> works as a prefix whatever you set, so if you forget yours, use \`@inter·punct set prefix ip!\`. Slash commands don\\'t use a prefix. The text form also works as \`ip!prefix\`, and without a new prefix it tells you the current one.

			**you**: \`/set prefix\`
			**inter·punct** [BOT]: <:failure:<id>> The current prefix for this server is ip!. To change it, use \`ip!set prefix new\\_prefix\`

			**Full Help**: <https://interpunct.info/help/settings/prefix>"
		`);
	});

	it("/ticket setup shows the ticket setup page", async () => {
		const s = setup();
		const ix = t.discord.slashCommand(s.general, s.member, "ticket", [
			{ type: 1, name: "setup", options: [] },
		]);
		const r = await t.discord.waitForInteractionResponse(ix);
		expect(t.discord.redact(r.data.content).split("\n").slice(0, 2))
			.toMatchInlineSnapshot(`
				[
				  "==== **Ticket setup** ====",
				  "",
				]
			`);
		// longer than a message takes: the rest follows in a followup
		const rest = await t.discord.waitForInteractionResponse(ix, { nth: 1 });
		expect(rest.kind).toBe("followup");
		expect(rest.data.content).toMatch(
			/\*\*Full Help\*\*: <https:\/\/interpunct.info\/help\/ticket\/setup>$/,
		);
	});
});
