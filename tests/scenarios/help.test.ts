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

			Purge messages in a channel. Skips pinned messages.

			**you**: ip!purge 1
			**inter·punct** [BOT]: @you, <:success:<id>> Succesfully deleted 1 message.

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

			Purge messages in a channel. Skips pinned messages.

			**you**: ?purge 1
			**inter·punct** [BOT]: @you, <:success:<id>> Succesfully deleted 1 message.

			**Full Help**: <https://interpunct.info/help/channels/purge?syntax=text>"
		`);
	});

	it("/help command:purge", async () => {
		expect(await slash(setup(), "purge")).toMatchInlineSnapshot(`
			" == **purge** ==
			Usage\\: \`/purge count:<message count>\`
			Permissions\\: You need Manage Messages in the channel.

			Purge messages in a channel. Skips pinned messages.

			**you**: \`/purge count:1\`
			**inter·punct** [BOT]: @you, <:success:<id>> Succesfully deleted 1 message.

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
			" ==== **inter·punct bot** ====

			- Configuration: \`/help command:configuration\` — settings for general parts of inter·punct
			- Games: \`/help command:games\` — games
			- Buttons: \`/help command:buttons\` — buttons
			- Tickets: \`/help command:ticket\` — creating tickets and stuff
			- Emoji: \`/help command:emoji\` — commands for managing emoji
			- Welcome/Goodbye Messages: \`/help command:messages\` — welcome/goodbye messages
			- Channels: \`/help command:channels\` — channel management
			- Administration: \`/help command:administration\` — commands to help administration
			- Custom Commands: \`/help command:customcommands\` — custom commands config
			- Fun: \`/help command:fun\` — fun commands
			- Speedrun: \`/help command:speedrun\` — speedrun.com integrations
			- Quickrank: \`/help command:quickrank\` — allow moderators to rank people quickly
			- Autodelete: \`/help command:autodelete\` — have inter·punct remove certain messages automatically

			**Full Help**: <https://interpunct.info/help>"
		`);
	});
});
