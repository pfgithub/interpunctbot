// The picture tests (src/bot/features/pictest), loaded only with INTERPUNCT_PICTURE_TESTS=1
// and only for the bot's owners: watching a channel reports the attachments of what is sent
// there, pictest flags reports a linked message's, pictest link and the upload form post
// pictures and report them (and any Message Update on them), and pictest refresh shows
// Discord's refreshed links.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { snowflake, type FakeUser } from "../harness/fake-discord";

const OWNER_ID = "900000000000000002";

describe("pictest", () => {
	const t = useBot({
		owners: [OWNER_ID],
		env: { INTERPUNCT_PICTURE_TESTS: "1" },
		edgeEnv: { INTERPUNCT_PICTURE_TESTS: "1" },
		// the 4-second wait for Discord to load posted pictures
		timerScale: 40,
	});

	function setup() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const owner: FakeUser = {
			...t.discord.createUser("hoster"),
			id: OWNER_ID,
		};
		guild.addMember(owner);
		t.discord.deliverGuild(guild);
		return { guild, general, owner };
	}

	const picture = (filename: string, flags: number) => ({
		id: snowflake(),
		filename,
		size: 1,
		url: `https://cdn.discordapp.com/attachments/1/2/${filename}`,
		proxy_url: `https://media.discordapp.net/attachments/1/2/${filename}`,
		content_type: "image/png",
		flags,
	});

	async function botSays(
		send: () => unknown,
		channel: ReturnType<typeof setup>["general"],
		match?: RegExp,
	) {
		const start = t.discord.mark();
		send();
		const posted = await t.discord.waitForBotMessage(channel, {
			after: start,
			...(match ? { match } : {}),
		});
		return t.discord.redact(posted.body.content);
	}

	it("only the bot's owners can use it", async () => {
		const s = setup();
		const member = t.discord.createUser("member");
		s.guild.addMember(member);
		expect(
			await botSays(
				() =>
					t.discord.userSends(s.general, member, "ip!pictest watch"),
				s.general,
			),
		).toBe(
			"<@<user:member>>, <:error:0> Only the bot's owner can use </pictest watch:<id>>.",
		);
	});

	it("watch reports the attachments of each message sent with a file", async () => {
		const s = setup();
		expect(
			await botSays(
				() =>
					t.discord.userSends(s.general, s.owner, "ip!pictest watch"),
				s.general,
			),
		).toBe(
			"<@<id>>, Watching this channel for 15 minutes: send a message with a picture.",
		);
		expect(
			await botSays(
				() =>
					t.discord.userSends(s.general, s.owner, "look", {
						attachments: [picture("cat.png", 8 | 16)],
					}),
				s.general,
				/🔎/,
			),
		).toMatch(
			/^🔎 \*\*message <id> from <@<id>>, when it was sent\*\* \(Message Create\)\n• attachment `cat\.png`: flags 24 \(spoiler, EXPLICIT\), not signed \(no ex\/is\/hm\)$/,
		);
	});

	it("flags reports a linked message's attachments", async () => {
		const s = setup();
		const m = t.discord.userSends(s.general, s.owner, "here", {
			attachments: [picture("dog.png", 0)],
		});
		expect(
			await botSays(
				() =>
					t.discord.userSends(
						s.general,
						s.owner,
						`ip!pictest flags https://discord.com/channels/${s.guild.id}/${s.general.id}/${m.id}`,
					),
				s.general,
			),
		).toMatch(
			/^<@<id>>, \*\*message <id> now\*\*\n• attachment `dog\.png`: flags 0 \(none\), not signed \(no ex\/is\/hm\)\nI'll post any Message Update on it for 15 minutes\.$/,
		);
	});

	it("link posts the picture as given and unsigned, and reports Message Updates on them", async () => {
		const s = setup();
		const url =
			"https://cdn.discordapp.com/attachments/1/2/cat.png?ex=ffffffff&is=00000001&hm=abc";
		const start = t.discord.mark();
		const said = await botSays(
			() =>
				t.discord.userSends(
					s.general,
					s.owner,
					`ip!pictest link <${url}>`,
				),
			s.general,
			/The link/,
		);
		expect(said).toBe(
			[
				"<@<id>>, The link: signed until <t:4294967295:f> (<t:4294967295:R>)",
				"**As given** (message <id>), 4 seconds later:",
				`• picture <${url}>: no loading state, no scan result, proxy no`,
				"**Without ex/is/hm** (message <id>), 4 seconds later:",
				"• picture <https://cdn.discordapp.com/attachments/1/2/cat.png>: no loading state, no scan result, proxy no",
				"I'll post any Message Update on these for 15 minutes.",
			].join("\n"),
		);
		const pictures = t.discord.callsSince(
			start,
			(c) =>
				c.route === "POST /channels/:channel/messages" &&
				c.body?.flags === 1 << 15,
		);
		const gallery = (label: string, media: string) => [
			{ type: 10, content: `**${label}**` },
			{ type: 12, items: [{ media: { url: media } }] },
		];
		expect(pictures.map((c) => c.body.components)).toEqual([
			gallery("As given", url),
			gallery(
				"Without ex/is/hm",
				"https://cdn.discordapp.com/attachments/1/2/cat.png",
			),
		]);
		const posted = t.discord
			.botMessagesIn(s.general)
			.find((m) => (m.flags ?? 0) & (1 << 15))!;
		const update = {
			id: posted.id,
			channel_id: s.general.id,
			guild_id: s.guild.id,
			attachments: [],
			components: [
				{
					type: 12,
					items: [
						{
							media: {
								url,
								proxy_url: "https://media.discordapp.net/x",
								loading_state: 2,
								width: 10,
								height: 20,
								content_scan_metadata: { flags: 1 },
							},
						},
					],
				},
			],
		};
		const shown = `• picture <${url}>: loaded, 10×20, scanned: EXPLICIT, proxy yes`;
		const updated = async () =>
			(
				await botSays(
					() => t.discord.dispatch("MESSAGE_UPDATE", update),
					s.general,
					/🔁/,
				)
			).replace(/<t:\d+:T>/, "<t:<now>:T>");
		expect(await updated()).toBe(
			`🔁 **As given: Message Update** (changed, <t:<now>:T>)\n${shown}`,
		);
		expect(await updated()).toBe(
			`🔁 **As given: Message Update** (nothing I show changed, <t:<now>:T>)\n${shown}`,
		);
	});

	it("link refuses what isn't a web address", async () => {
		const s = setup();
		expect(
			await botSays(
				() =>
					t.discord.userSends(
						s.general,
						s.owner,
						"ip!pictest link not a link",
					),
				s.general,
			),
		).toBe("<@<id>>, That isn't a web address.");
	});

	it("refresh asks Discord for fresh links, as given and unsigned", async () => {
		const s = setup();
		expect(
			await botSays(
				() =>
					t.discord.userSends(
						s.general,
						s.owner,
						"ip!pictest refresh https://cdn.discordapp.com/attachments/1/2/a.png?ex=1&is=2&hm=3",
					),
				s.general,
			),
		).toBe(
			[
				"<@<id>>, The link: EXPIRED <t:1:f> (<t:1:R>)",
				"As given:",
				"• <https://cdn.discordapp.com/attachments/1/2/a.png?ex=1&is=2&hm=3>",
				"  → <https://cdn.discordapp.com/attachments/1/2/a.png?ex=1&is=2&hm=3> (EXPIRED <t:1:f> (<t:1:R>))",
				"Without ex/is/hm:",
				"• <https://cdn.discordapp.com/attachments/1/2/a.png>",
				"  → <https://cdn.discordapp.com/attachments/1/2/a.png> (not signed (no ex/is/hm))",
			].join("\n"),
		);
	});

	it("upload opens a form, and reports the uploaded file and three ways of posting it", async () => {
		const s = setup();
		t.discord.external.set("dummyimage.com/*", {
			status: 200,
			contentType: "image/png",
			body: "PNGDATA",
		});
		const start = t.discord.mark();
		t.discord.userSends(s.general, s.owner, "ip!pictest upload");
		const shown = await t.discord.waitForBotMessage(s.general, {
			after: start,
		});
		expect(t.discord.redact(shown.body.content)).toBe(
			"<@<id>>, Press to upload a picture for the test.",
		);
		const msg = t.discord.botMessagesIn(s.general).at(-1)!;
		const buttonId = (msg.components as any)[0].components[0].custom_id;
		const click = t.discord.clickButton(msg, s.owner, buttonId);
		const modal = await t.discord.waitForInteractionResponse(click);
		expect(modal).toEqual({
			kind: "callback",
			type: 9,
			data: {
				custom_id: "PICTESTUP",
				title: "Picture test",
				components: [
					{
						type: 18,
						label: "Picture",
						description:
							"Any picture. It's only used for this test.",
						component: {
							type: 19,
							custom_id: "file",
							file_types: ["image"],
						},
					},
				],
			},
		});
		const attachment = {
			id: snowflake(),
			filename: "my.cat.png",
			size: 7,
			url: "https://dummyimage.com/cat.png?ex=ffffffff&is=1&hm=2",
			proxy_url: "https://media.discordapp.net/cat.png",
			content_type: "image/png",
			flags: 2,
			ephemeral: true,
		};
		const ix = t.discord.submitLabelledModal(
			s.general,
			s.owner,
			modal.data.custom_id,
			{ file: { type: 19, values: [attachment.id] } },
			{
				message: msg,
				resolved: { attachments: { [attachment.id]: attachment } },
			},
		);
		await t.discord.waitForInteractionResponse(ix, { nth: 1 });
		expect(t.discord.redact(t.discord.replyMessage(ix).content)).toBe(
			[
				"**What the form gave me**",
				"• `my.cat.png` (image/png, 7 bytes): flags 2 (thumbnail), ephemeral",
				"• link <https://dummyimage.com/cat.png?ex=ffffffff&is=1&hm=2>: signed until <t:4294967295:f> (<t:4294967295:R>)",
				"• downloading it now: 7 bytes",
				"**Refreshing the form's link**",
				"• <https://dummyimage.com/cat.png?ex=ffffffff&is=1&hm=2>",
				"  → <https://dummyimage.com/cat.png?ex=ffffffff&is=1&hm=2> (signed until <t:4294967295:f> (<t:4294967295:R>))",
				"**Form link, as given** (message <id>), 4 seconds later:",
				"• picture <https://dummyimage.com/cat.png?ex=ffffffff&is=1&hm=2>: no loading state, no scan result, proxy no",
				"**Form link without ex/is/hm** (message <id>), 4 seconds later:",
				"• picture <https://dummyimage.com/cat.png>: no loading state, no scan result, proxy no",
				"**Sent in the message (uploaded again, kept in memory only)** (message <id>), 4 seconds later:",
				"• attachment `picture.png`: flags missing, not signed (no ex/is/hm)",
				"• picture <attachment://picture.png>: no loading state, no scan result, proxy no",
				"I'll post any Message Update on these for 15 minutes. Later, try </pictest refresh:<id>> and </pictest link:<id>> with the links above.",
			].join("\n"),
		);
	});
});
