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

			Delete the last messages in this channel, skipping pinned ones. Pinned messages count toward the number but are kept. In the text form, your command message is one of them. Messages older than about two weeks are deleted one at a time, which is slower; <@<user:bot>> shows a progress message meanwhile. <@<user:bot>> needs Manage Messages in the channel.

			== **Common problems** ==
			- "…does not have some of the permissions it needs to run this command"\\: give <@<user:bot>> Manage Messages in the channel.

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

			Delete the last messages in this channel, skipping pinned ones. Pinned messages count toward the number but are kept. In the text form, your command message is one of them. Messages older than about two weeks are deleted one at a time, which is slower; <@<user:bot>> shows a progress message meanwhile. <@<user:bot>> needs Manage Messages in the channel.

			== **Common problems** ==
			- "…does not have some of the permissions it needs to run this command"\\: give <@<user:bot>> Manage Messages in the channel.

			**you**: ?purge 4
			**inter·punct** [BOT]: @you, <:success:<id>> Succesfully deleted 3 messages. \\(Skipped 1 pinned messages\\)

			**you**: ?purge 101
			**inter·punct** [BOT]: @you, <:failure:<id>> Message limit must be between 1 and 100

			**Full Help**: <https://interpunct.info/help/channels/purge?syntax=text>"
		`);
	});

	it("/help command:purge", async () => {
		expect(await slash(setup(), "purge")).toMatchInlineSnapshot(`
			" == **purge** ==
			Usage\\: \`/purge count:<message count>\`
			Permissions\\: You need Manage Messages in the channel.

			Delete the last messages in this channel, skipping pinned ones. Pinned messages count toward the number but are kept. In the text form, your command message is one of them. Messages older than about two weeks are deleted one at a time, which is slower; <@<user:bot>> shows a progress message meanwhile. <@<user:bot>> needs Manage Messages in the channel.

			== **Common problems** ==
			- "…does not have some of the permissions it needs to run this command"\\: give <@<user:bot>> Manage Messages in the channel.

			**you**: \`/purge count:4\`
			**inter·punct** [BOT]: @you, <:success:<id>> Succesfully deleted 3 messages. \\(Skipped 1 pinned messages\\)

			**you**: \`/purge count:101\`
			**inter·punct** [BOT]: @you, <:failure:<id>> Message limit must be between 1 and 100

			**Full Help**: <https://interpunct.info/help/channels/purge>"
		`);
	});

	it("/help command:ticket welcome", async () => {
		expect(await slash(setup(), "ticket welcome")).toMatchInlineSnapshot(`
			" == **ticket welcome** ==
			Usage\\: \`/ticket welcome message:<Welcome Message...>\`
			Permissions\\: You need Manage Server, or the bot manager role.

			Set the message to be sent to users when they create a ticket. Do \`/ticket welcome\` to unset.

			**Full Help**: <https://interpunct.info/help/ticket/welcome>"
		`);
	});

	it("/help (the overview)", async () => {
		expect(await slash(setup())).toMatchInlineSnapshot(`
			" ==== **inter·punct help** ====
			<@<user:bot>> helps you run a Discord server\\: tickets, autodelete rules, role buttons, welcome messages, and games for your members. Just added the bot? Start with \`/help command:start\`.

			== **Set up your server** ==
			- \`/help command:configuration\`\\: the text command prefix, who can manage the bot, who sees error messages, turning fun commands off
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
			- \`/help command:fun\`\\: reminders, votes, minesweeper and other small commands

			**Full Help**: <https://interpunct.info/help>"
		`);
	});
});
