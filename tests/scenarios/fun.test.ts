// Deterministic fun commands. Random ones (needle, bubblewrap, randomword,
// minesweeper boards) are only checked for shape.
import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";

const POST_MSG = "POST /channels/:channel_id/messages";

describe("fun commands", () => {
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
					(c.body.embeds?.length
						? " [embed] " +
							JSON.stringify(t.discord.redact(c.body.embeds))
						: ""),
			);
	}

	it("tiny / small", async () => {
		const s = setup();
		expect(await run(s.general, s.member, "ip!tiny Hello World"))
			.toMatchInlineSnapshot(`
			[
			  "<@<user:member>>,  ᴴᵉˡˡᵒ ᵂᵒʳˡᵈ",
			]
		`);
		expect(await run(s.general, s.member, "ip!small Hello World"))
			.toMatchInlineSnapshot(`
			[
			  "<@<user:member>>,  Hᴇʟʟᴏ Wᴏʀʟᴅ",
			]
		`);
	});

	it("award", async () => {
		const s = setup();
		expect(
			await run(
				s.general,
				s.member,
				`ip!award <@${s.owner.id}> best owner`,
			),
		).toMatchInlineSnapshot(`
			[
			  "<@<user:member>>,  
			**=============== 🏅 =================**
			                         Congratulations <@<user:owner>>,
			               You have been granted the award:
			                                 **best owner**
			            for all your dedication and hard work!
			**===================================**",
			]
		`);
	});

	it("color", async () => {
		const s = setup();
		expect(await run(s.general, s.member, "ip!color #ff8800"))
			.toMatchInlineSnapshot(`
			[
			  "<@<user:member>>,  Color #ff8800: https://dummyimage.com/300x300/%23ff8800/fff&text=%23ff8800",
			]
		`);
	});

	it("vote posts the statement, reacts 👍/👎 on its own message, then edits it", async () => {
		const s = setup();
		const start = t.discord.mark();
		t.discord.userSends(
			s.general,
			s.member,
			"ip!vote pineapple belongs on pizza",
		);
		await t.discord.waitForCall(
			(c) =>
				c.route ===
				"PUT /channels/:channel_id/messages/:message_id/reactions/:emoji/@me",
			{ after: start },
		);
		await new Promise((r) => setTimeout(r, 300));
		expect(
			t.discord
				.callsSince(start, (c) => c.method !== "GET")
				.map((c) => `${c.method} ${t.discord.redact(c.path)}`),
		).toMatchInlineSnapshot(`
				[
				  "POST /channels/<channel:general>/messages",
				  "PUT /channels/<channel:general>/messages/<id>/reactions/%F0%9F%91%8D/@me",
				  "PUT /channels/<channel:general>/messages/<id>/reactions/%F0%9F%91%8E/@me",
				  "PATCH /channels/<channel:general>/messages/<id>",
				]
			`);
	});

	it("cube / snek / botdev / play / accept all", async () => {
		const s = setup();
		expect(await run(s.general, s.member, "ip!cube")).toMatchSnapshot();
		expect(await run(s.general, s.member, "ip!snek")).toMatchSnapshot();
		expect(await run(s.general, s.member, "ip!botdev")).toMatchSnapshot();
		expect(
			await run(s.general, s.member, "ip!play never gonna give you up"),
		).toMatchSnapshot();
		expect(
			await run(s.general, s.member, "ip!accept all"),
		).toMatchSnapshot();
	});

	it("needle / bubblewrap reply with something", async () => {
		const s = setup();
		expect(
			(await run(s.general, s.member, "ip!needle")).length,
		).toBeGreaterThan(0);
		expect(
			(await run(s.general, s.member, "ip!bubblewrap")).length,
		).toBeGreaterThan(0);
	});

	it("minesweeper posts a spoiler-tag board", async () => {
		const s = setup();
		const [board] = await run(s.general, s.member, "ip!minesweeper");
		expect(board).toMatch(/\|\|/);
	});
});
