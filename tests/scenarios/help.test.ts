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

	async function text(s: ReturnType<typeof setup>, content: string, user = s.member): Promise<string> {
		const start = t.discord.mark();
		t.discord.userSends(s.general, user, content);
		const msg = await t.discord.waitForBotMessage(s.general, { after: start });
		return t.discord.redact(msg.body.content);
	}

	async function slash(s: ReturnType<typeof setup>, command?: string): Promise<string> {
		const ix = t.discord.slashCommand(s.general, s.member, "help", command ? [{ type: 3, name: "command", value: command }] : []);
		const r = await t.discord.waitForInteractionResponse(ix);
		return t.discord.redact(r.data.content);
	}

	it("ip!help purge", async () => {
		expect(await text(setup(), "ip!help purge")).toMatchInlineSnapshot(`
			"<@<user:member>>,  == **purge** ==
			Usage\\: \`ip!purge <message count>\`
			Permissions\\: runner needs manage\\_messages\\_thischannel.

			Purge messages in a channel. Skips pinned messages.

			**you**: ip!purge 1
			**inter·punct** [BOT]: @you, <:success:<id>> Succesfully deleted 1 message.

			**Full Help**: <https://interpunct.info/help/channels/purge>"
		`);
	});

	it("ip!help purge with a custom prefix", async () => {
		const s = setup();
		await text(s, "ip!set prefix ?", s.guild.owner);
		expect(await text(s, "?help purge")).toMatchInlineSnapshot(`
			"<@<user:member>>,  == **purge** ==
			Usage\\: \`?purge <message count>\`
			Permissions\\: runner needs manage\\_messages\\_thischannel.

			Purge messages in a channel. Skips pinned messages.

			**you**: ?purge 1
			**inter·punct** [BOT]: @you, <:success:<id>> Succesfully deleted 1 message.

			**Full Help**: <https://interpunct.info/help/channels/purge>"
		`);
	});

	it("/help command:purge", async () => {
		expect(await slash(setup(), "purge")).toMatchInlineSnapshot(`
			" == **purge** ==
			Usage\\: \`@inter·punct purge <message count>\`
			Permissions\\: runner needs manage\\_messages\\_thischannel.

			Purge messages in a channel. Skips pinned messages.

			**you**: @inter·punct purge 1
			**inter·punct** [BOT]: @you, <:success:<id>> Succesfully deleted 1 message.

			**Full Help**: <https://interpunct.info/help/channels/purge>"
		`);
	});

	it("/help command:ticket welcome", async () => {
		expect(await slash(setup(), "ticket welcome")).toMatchInlineSnapshot(`
			" == **ticket welcome** ==
			Usage\\: \`@inter·punct ticket welcome <Welcome Message...>\`
			Permissions\\: runner needs manage\\_bot.

			Set the message to be sent to users when they create a ticket. Do \`@inter·punct ticket welcome\` to unset.

			**Full Help**: <https://interpunct.info/help/ticket/welcome>"
		`);
	});

	it("/help (the overview)", async () => {
		expect(await slash(setup())).toMatchInlineSnapshot(`
			" ==== **inter·punct bot** ====

			- Configuration: \`@inter·punct help configuration\` — settings for general parts of inter·punct
			- Games: \`@inter·punct help games\` — games
			- Buttons: \`@inter·punct help buttons\` — buttons
			- Tickets: \`@inter·punct help ticket\` — creating tickets and stuff
			- Emoji: \`@inter·punct help emoji\` — commands for managing emoji
			- Welcome/Goodbye Messages: \`@inter·punct help messages\` — welcome/goodbye messages
			- Channels: \`@inter·punct help channels\` — channel management
			- Administration: \`@inter·punct help administration\` — commands to help administration
			- Custom Commands: \`@inter·punct help customcommands\` — custom commands config
			- Fun: \`@inter·punct help fun\` — fun commands
			- Speedrun: \`@inter·punct help speedrun\` — speedrun.com integrations
			- Quickrank: \`@inter·punct help quickrank\` — allow moderators to rank people quickly
			- Autodelete: \`@inter·punct help autodelete\` — have inter·punct remove certain messages automatically

			**Full Help**: <https://interpunct.info/help>"
		`);
	});
});
