// Message tools: /send writes a message for the bot to post in one channel or several;
// Apps → Edit message and View source on a message; the old commands that did these
// by a link say where they went.

import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import {
	Perm,
	type FakeChannel,
	type FakeGuild,
	type FakeMessage,
	type FakeUser,
} from "../../sim/fake-discord";
import { postsAnswering } from "../harness/conversation";
import { buttonsOf } from "../harness/layout";
import { allComponents, type Component } from "../../sim/flow/view";
import { ROUTES } from "../../sim/fake-discord/route-names";
import { waitForBot } from "../../sim/fake-discord/waiting";
import { designCode } from "../../src/bot/framework";

const EPHEMERAL = 1 << 6;

/** A modal's text inputs: in labels (type 18), or in legacy action rows. */
const inputsOf = (modal: { data: { components: Component[] } }): Component[] =>
	modal.data.components.flatMap((c) =>
		c.component ? [c.component] : (c.components ?? []),
	);

describe("message tools", () => {
	const t = useBot();

	function setup() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const member = guild.addUser("member");
		return { guild, general, member, owner: guild.owner };
	}

	/** Run a command; returns the redacted contents of everything the bot posted in the channel. */
	async function run(channel: FakeChannel, user: FakeUser, cmd: string) {
		return (await postsAnswering(t.discord, channel, user, cmd)).map((c) =>
			t.discord.redact(c.body.content ?? ""),
		);
	}

	const linkTo = (guild: FakeGuild, msg: FakeMessage) =>
		`https://discord.com/channels/${guild.id}/${msg.channel_id}/${msg.id}`;

	// ---------------------------------------------------------------- send

	describe("send", () => {
		const slashSend = async (s: ReturnType<typeof setup>, user: FakeUser) =>
			await t.discord.waitForInteractionResponse(
				t.discord.slashCommand(s.general, user, "send"),
			);
		/** The Send form submitted: these channels and this text. */
		async function submitForm(
			s: ReturnType<typeof setup>,
			user: FakeUser,
			channels: FakeChannel[],
			value: string,
		) {
			const start = t.discord.mark();
			const r = await t.discord.waitForInteractionResponse(
				t.discord.submitLabelledModal(s.general, user, "SENDMSG", {
					channels: { type: 8, values: channels.map((c) => c.id) },
					value: { type: 4, value },
				}),
			);
			const sent = t.discord.callsSince(
				start,
				(c) => c.route === ROUTES.postMessage,
			);
			return { r, sent };
		}

		it("/send opens the form: the channels, this one chosen, and the message", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			const modal = await slashSend(s, s.owner);
			expect(modal.type).toBe(9);
			// the route's id, then the kept form's row (Keep editing)
			expect(modal.data.custom_id).toMatch(/^SENDMSG\|~~f\w+$/);
			expect(
				inputsOf(modal).map((input) => [
					input.custom_id,
					input.type,
					input.max_length,
					input.required,
					t.discord.redact(input.default_values ?? []),
				]),
				// a design code from the website can be longer than a message's 2000
			).toMatchInlineSnapshot(`
				[
				  [
				    "channels",
				    8,
				    undefined,
				    undefined,
				    [
				      {
				        "id": "<channel:general>",
				        "type": "channel",
				      },
				    ],
				  ],
				  [
				    "value",
				    4,
				    4000,
				    true,
				    [],
				  ],
				]
			`);
		});

		it("posts in each channel chosen, without pings, and says where privately", async () => {
			const s = setup();
			const other = s.guild.addChannel("other");
			t.discord.deliverGuild(s.guild);
			const { r, sent } = await submitForm(
				s,
				s.owner,
				[s.general, other],
				"hello **world**\nsecond line @everyone",
			);
			expect(t.discord.redact(r.data.content)).toBe(
				"<:success:0> Sent in <#<channel:general>> and <#<channel:other>>.",
			);
			expect(r.data.flags & EPHEMERAL).toBe(EPHEMERAL);
			// a link to each message posted, named by its channel
			const posted = (channel: FakeChannel) =>
				t.discord.botMessagesIn(channel).at(-1)!.id;
			expect(
				allComponents(r.data.components)
					.filter((c) => c.type === 2)
					.map((c) => [c.label, c.url]),
			).toEqual([
				[
					"#general",
					`https://discord.com/channels/${s.guild.id}/${s.general.id}/${posted(s.general)}`,
				],
				[
					"#other",
					`https://discord.com/channels/${s.guild.id}/${other.id}/${posted(other)}`,
				],
			]);
			expect(
				sent.map((c) => [
					t.discord.redact(c.params.channel),
					c.body.content,
				]),
			).toEqual([
				["<channel:general>", "hello **world**\nsecond line @everyone"],
				["<channel:other>", "hello **world**\nsecond line @everyone"],
			]);
			for (const c of sent)
				expect(c.body.allowed_mentions).toEqual({
					parse: [],
					roles: [],
					users: [],
				});
		});

		it("a channel where the sender can't manage messages, or inter·punct can't post, is left out and said", async () => {
			const s = setup();
			const mods = s.guild.addRole("mods", Perm.ManageMessages);
			const mod = s.guild.addUser("mod", [mods]);
			const announcements = s.guild.addChannel("announcements", {
				overwrites: [
					{
						id: mods.id,
						type: 0,
						allow: 0n,
						deny: Perm.ManageMessages,
					},
				],
			});
			const locked = s.guild.addChannel("locked", {
				overwrites: [
					{
						id: t.discord.botUser.id,
						type: 1,
						allow: 0n,
						deny: Perm.SendMessages,
					},
				],
			});
			t.discord.deliverGuild(s.guild);
			const { r, sent } = await submitForm(
				s,
				mod,
				[s.general, announcements, locked],
				"hi",
			);
			expect(t.discord.redact(r.data.content)).toMatchInlineSnapshot(`
				"<:warning:0> Sent in <#<channel:general>>, but not everywhere.
				You need the **Manage Messages** permission in <#<channel:announcements>> to have inter·punct post there.
				inter·punct can't send messages in <#<channel:locked>>. Give it **Send Messages** there, or choose another channel."
			`);
			expect(sent.map((c) => t.discord.redact(c.params.channel))).toEqual(
				["<channel:general>"],
			);
			// Keep editing: the form again, with the message and the channels that refused it
			const answer = {
				...t.discord.botMessagesIn(s.general).at(-1)!,
				components: r.data.components,
			};
			const keep = buttonsOf(answer).find(
				(b) => b.label === "Keep editing",
			)!;
			const again = await t.discord.waitForInteractionResponse(
				t.discord.clickButton(answer, mod, keep.custom_id!),
			);
			expect(again.type).toBe(9);
			expect(
				inputsOf(again).map((i) => i.value ?? i.default_values),
			).toEqual([
				[
					{ id: announcements.id, type: "channel" },
					{ id: locked.id, type: "channel" },
				],
				"hi",
			]);
		});

		it("more than one message's 2000 characters, or an empty message, is refused", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			for (const value of ["y".repeat(2001), "  \n "]) {
				const { r, sent } = await submitForm(
					s,
					s.owner,
					[s.general],
					value,
				);
				expect(r.data.flags & EPHEMERAL).toBe(EPHEMERAL);
				expect(t.discord.redact(r.data.content)).toMatchSnapshot();
				expect(sent).toEqual([]);
			}
		});

		it("a refused Send keeps what was typed: Keep editing opens the form with it", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			const modal = await slashSend(s, s.owner);
			const typed = "y".repeat(2001);
			const ix = t.discord.submitLabelledModal(
				s.general,
				s.owner,
				modal.data.custom_id,
				{
					channels: { type: 8, values: [s.general.id] },
					value: { type: 4, value: typed },
				},
			);
			await t.discord.waitForInteractionResponse(ix);
			const refused = t.discord.replyMessage(ix);
			const keep = buttonsOf(refused).find(
				(b) => b.label === "Keep editing",
			)!;
			const again = await t.discord.waitForInteractionResponse(
				t.discord.clickButton(refused, s.owner, keep.custom_id!),
			);
			expect(again.type).toBe(9);
			expect(again.data.custom_id).toBe(modal.data.custom_id);
			expect(
				inputsOf(again).map((i) => i.value ?? i.default_values),
			).toEqual([[{ id: s.general.id, type: "channel" }], typed]);
			// sent once it fits: the form is done with, and Keep editing says so
			await t.discord.waitForInteractionResponse(
				t.discord.submitLabelledModal(
					s.general,
					s.owner,
					modal.data.custom_id,
					{
						channels: { type: 8, values: [s.general.id] },
						value: { type: 4, value: "short" },
					},
				),
			);
			const late = await t.discord.waitForInteractionResponse(
				t.discord.clickButton(refused, s.owner, keep.custom_id!),
			);
			expect(t.discord.redact(late.data.content)).toBe(
				"This form is out of date. Open it again from its button or command.",
			);
		});

		it("ip!send without channels answers with Write, which opens the form; each checks Manage Messages", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			expect(await run(s.general, s.owner, "ip!send")).toEqual([
				"Press **Write** to write the message and choose the channels. inter·punct posts it there.",
			]);
			const msg = t.discord.botMessagesIn(s.general).at(-1)!;
			const button = buttonsOf(msg)[0]!;
			expect(button.custom_id).toBe("#0#SENDMSG");
			const modal = await t.discord.waitForInteractionResponse(
				t.discord.clickButton(msg, s.owner, button.custom_id!),
			);
			expect([modal.type, modal.data.custom_id]).toEqual([
				9,
				expect.stringMatching(/^SENDMSG\|~~f\w+$/),
			]);
			// a member without Manage Messages: the command, the button and the submit
			expect(await run(s.general, s.member, "ip!send"))
				.toMatchInlineSnapshot(`
					[
					  "<:error:0> You need the **Manage Messages** permission to use \`ip!send\`.",
					]
				`);
			const pressed = await t.discord.waitForInteractionResponse(
				t.discord.clickButton(msg, s.member, button.custom_id!),
			);
			expect(
				t.discord.redact(pressed.data.content),
			).toMatchInlineSnapshot(
				`"<:error:0> You need the **Manage Messages** permission to do that."`,
			);
			const { r, sent } = await submitForm(
				s,
				s.member,
				[s.general],
				"sneaky",
			);
			expect(t.discord.redact(r.data.content)).toMatchInlineSnapshot(
				`"<:error:0> You need the **Manage Messages** permission to do that."`,
			);
			expect(sent).toEqual([]);
			expect((await slashSend(s, s.member)).type).toBe(4);
		});

		it("a channel where Discord refuses my message is said", async () => {
			const s = setup();
			const other = s.guild.addChannel("other");
			t.discord.deliverGuild(s.guild);
			// Discord refuses the bot's messages in #other before the bot hears of the change
			// (no CHANNEL_UPDATE yet)
			other.permission_overwrites = [
				{
					id: t.discord.botUser.id,
					type: 1,
					allow: 0n,
					deny: Perm.SendMessages,
				},
			];
			const { r, sent } = await submitForm(
				s,
				s.owner,
				[s.general, other],
				"hi",
			);
			expect(t.discord.redact(r.data.content)).toMatchInlineSnapshot(`
				"<:warning:0> Sent in <#<channel:general>>, but not everywhere.
				Couldn't post in <#<channel:other>>. Check that inter·punct can View Channel and Send Messages there."
			`);
			expect(sent.map((c) => t.discord.redact(c.params.channel))).toEqual(
				["<channel:general>", "<channel:other>"],
			);
		});

		it("a form opened before it had channels posts in its own channel", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			const start = t.discord.mark();
			const r = await t.discord.waitForInteractionResponse(
				t.discord.submitModal(s.general, s.owner, "SENDMSG", ["hi"]),
			);
			expect(t.discord.redact(r.data.content)).toBe(
				"<:success:0> Sent in <#<channel:general>>.",
			);
			expect(
				t.discord
					.callsSince(start, (c) => c.route === ROUTES.postMessage)
					.map((c) => c.body.content),
			).toEqual(["hi"]);
		});

		it("a design code that doesn't check out is refused, saying what's wrong with it", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			const link = {
				type: 2,
				style: 5,
				url: "https://interpunct.info",
				label: "Site",
			};
			const text = { type: 10, content: "hi" };
			/** a row holding one of the bot's own blocks, as the editor places it */
			const block = (name: string) => ({
				type: 1,
				components: [
					{
						type: 2,
						style: 2,
						label: name,
						custom_id: "ipslot:" + name,
					},
				],
			});
			const designs: unknown[] = [
				[],
				[{ type: 14 }],
				Array.from({ length: 41 }, () => ({ type: 14 })),
				[{ type: 12, items: [{ media: { url: "" } }] }],
				[{ type: 1, components: [{ ...link, url: "not a link" }] }],
				[
					{
						type: 12,
						items: [
							{ media: { url: "https://example.com/a.png" } },
						],
					},
				],
				[{ type: 9, components: [{ type: 2 }], accessory: link }],
				[{ type: 10, content: "x".repeat(4001) }],
				[{ type: 1, components: [text] }],
				[
					{
						type: 1,
						components: [
							{ type: 2, style: 1, custom_id: "x", label: "x" },
						],
					},
				],
				[
					{
						type: 1,
						components: [{ ...link, label: undefined }],
					},
				],
				[{ type: 9, components: [], accessory: link }],
				[text, block("nosuchblock")],
				[{ type: 1, components: [] }],
				[{ type: 12, items: [] }],
				[{ type: 17, components: [{ type: 17, components: [] }] }],
				[{ type: 99 }],
				...["ticket", "rank", "open", "buttons", "row"].map((name) => [
					text,
					block(name),
				]),
			];
			const codeOf = (d: unknown) =>
				"ipd1." +
				deflateRawSync(JSON.stringify(d)).toString("base64url");
			const codes = [
				...designs.map(codeOf),
				// cut short when copied
				codeOf([text]).slice(0, -6),
			];
			const answers: string[] = [];
			for (const code of codes) {
				const { r, sent } = await submitForm(
					s,
					s.owner,
					[s.general],
					code,
				);
				expect(sent).toEqual([]);
				answers.push(t.discord.redact(r.data.content));
			}
			expect(answers).toMatchInlineSnapshot(`
				[
				  "<:error:0> That design has nothing in it.",
				  "<:error:0> That design has no text or pictures.",
				  "<:error:0> That design has more than 40 parts.",
				  "<:error:0> A picture in that design has no web address.",
				  "<:error:0> A button in that design has no web address.",
				  "<:error:0> Pictures in a design have to be posted in Discord first. Post the picture in any channel, then use its Copy Media Link (on a phone: hold it, Share, Copy Link).",
				  "<:error:0> A section in that design has something that isn't text.",
				  "<:error:0> That design has more than 4000 characters of text.",
				  "<:error:0> That design has something that isn't a part.",
				  "<:error:0> Buttons in a design can only be links, or inter·punct's own blocks from the editor. inter·punct doesn't know what another button would do.",
				  "<:error:0> A link button in that design has no label.",
				  "<:error:0> A section in that design needs 1 to 3 texts.",
				  "<:error:0> That design has a block of inter·punct's that this version doesn't know.",
				  "<:error:0> A row in that design needs 1 to 5 buttons.",
				  "<:error:0> A gallery in that design needs 1 to 10 pictures.",
				  "<:error:0> A box in that design has another box in it.",
				  "<:error:0> That design has a part inter·punct can't show (only text, sections, pictures, separators, boxes and link buttons).",
				  "<:error:0> The **Close and Claim** block in that design isn't part of this message. Take it out in the editor.",
				  "<:error:0> The **Rank menu** block in that design isn't part of this message. Take it out in the editor.",
				  "<:error:0> The **Open a ticket** block in that design isn't part of this message. Take it out in the editor.",
				  "<:error:0> The **Role buttons** block in that design isn't part of this message. Take it out in the editor.",
				  "<:error:0> The **inter·punct's buttons** block in that design isn't part of this message. Take it out in the editor.",
				  "<:error:0> That design code is cut short or changed. Copy it from the website again.",
				]
			`);
		});
	});

	// ---------------------------------------------------------------- Edit, View source

	describe("Edit", () => {
		/**
		 * A bot message in #general, and an Edit button for it (`EDITMSG|…`, as the menu's
		 * Edit opens and the old editmsg posted).
		 */
		async function editPrompt(
			s: ReturnType<typeof setup>,
			msg?: FakeMessage,
		) {
			t.discord.deliverGuild(s.guild);
			if (!msg) {
				await run(s.general, s.owner, "ip!snek");
				msg = t.discord.botMessagesIn(s.general).at(-1)!;
			}
			const id = `EDITMSG|${s.general.id}|${msg.id}`;
			const prompt = t.discord.botMessageWith(s.general, [id]);
			return { msg, prompt, button: { custom_id: id } };
		}
		/** Press Edit; returns the interaction response (a modal, or an error). */
		async function pressEdit(
			prompt: FakeMessage,
			user: FakeUser,
			customId: string,
		) {
			const ix = t.discord.clickButton(prompt, user, customId);
			return await t.discord.waitForInteractionResponse(ix);
		}
		async function submit(
			s: ReturnType<typeof setup>,
			prompt: FakeMessage,
			user: FakeUser,
			customId: string,
			value: string,
		) {
			const ix = t.discord.submitModal(
				s.general,
				user,
				customId,
				value,
				prompt,
			);
			return await t.discord.waitForInteractionResponse(ix);
		}

		it("an Edit button opens a modal with the message's text, and submitting edits it", async () => {
			const s = setup();
			const before = t.discord.externalCalls.length;
			const { msg, prompt, button } = await editPrompt(s);
			const modal = await pressEdit(prompt, s.owner, button.custom_id);
			expect(modal.type).toBe(9);
			expect(modal.data.custom_id).toMatch(
				new RegExp(`^EDITMSG\\|${s.general.id}\\|${msg.id}\\|~~f\\w+$`),
			);
			expect(modal.data.title).toBe("Edit message");
			const input = inputsOf(modal)[0];
			expect(input).toMatchObject({
				type: 4,
				custom_id: "value",
				style: 2,
				max_length: 4000,
				required: true,
				value: msg.content,
			});

			const start = t.discord.mark();
			const r = await submit(
				s,
				prompt,
				s.owner,
				button.custom_id,
				"edited @everyone",
			);
			expect(t.discord.redact(r.data.content)).toBe(
				"<:success:0> Message edited.",
			);
			expect(r.data.flags & EPHEMERAL).toBe(EPHEMERAL);
			expect(msg.content).toBe("edited @everyone");
			expect(
				allComponents(r.data.components)
					.filter((c) => c.type === 2)
					.map((c) => [c.label, c.url]),
			).toEqual([
				[
					"Go to message",
					`https://discord.com/channels/${s.guild.id}/${s.general.id}/${msg.id}`,
				],
			]);
			const edit = t.discord.callsSince(
				start,
				(c) =>
					c.route === ROUTES.editMessage &&
					c.params.message === msg.id,
			);
			expect(edit).toHaveLength(1);
			expect(edit[0]!.body.allowed_mentions).toEqual({
				parse: [],
				users: [],
				roles: [],
			});
			// only the text: the message keeps its embeds and buttons
			expect(edit[0]!.body).not.toHaveProperty("components");
			expect(edit[0]!.body).not.toHaveProperty("embeds");
			// nothing leaves for a link shortener any more
			expect(t.discord.externalCalls.slice(before)).toEqual([]);
		});

		it("the button and the modal check the permission of whoever uses them", async () => {
			const s = setup();
			const { msg, prompt, button } = await editPrompt(s);
			const original = msg.content;
			const r = await pressEdit(prompt, s.member, button.custom_id);
			expect(r.type).toBe(4);
			expect(r.data.flags & EPHEMERAL).toBe(EPHEMERAL);
			expect(t.discord.redact(r.data.content)).toBe(
				"<:error:0> You need the **Manage Messages** permission in <#<channel:general>> to edit inter·punct's messages there.",
			);
			// a hand-made submit is refused too
			const r2 = await submit(
				s,
				prompt,
				s.member,
				button.custom_id,
				"hijacked",
			);
			expect(t.discord.redact(r2.data.content)).toBe(
				"<:error:0> You need the **Manage Messages** permission in <#<channel:general>> to edit inter·punct's messages there.",
			);
			expect(msg.content).toBe(original);
		});

		it("more than 2000 characters", async () => {
			const s = setup();
			const { msg, prompt, button } = await editPrompt(s);
			const original = msg.content;
			const r = await submit(
				s,
				prompt,
				s.owner,
				button.custom_id,
				"x".repeat(2001),
			);
			expect(t.discord.redact(r.data.content)).toBe(
				"<:error:0> A message can have at most 2000 characters. This one has 2001.",
			);
			expect(msg.content).toBe(original);
		});

		it("a message longer than the editor holds", async () => {
			const s = setup();
			const long = t.discord.existingMessage(
				s.general,
				t.discord.botUser,
				"y".repeat(4001),
			);
			const { prompt, button } = await editPrompt(s, long);
			const r = await pressEdit(prompt, s.owner, button.custom_id);
			expect(r.type).toBe(4);
			expect(t.discord.redact(r.data.content)).toBe(
				"<:error:0> That message has 4001 characters, more than the editor holds (4000).",
			);
		});

		it("Discord slow to give the message: too late to open the editor, says so", async () => {
			const s = setup();
			const { prompt, button } = await editPrompt(s);
			// past the auto-defer (2 s): a modal has to be the first response
			t.discord.slowRoutes.set(ROUTES.getMessage, 2600);
			try {
				const ix = t.discord.clickButton(
					prompt,
					s.owner,
					button.custom_id,
				);
				await t.discord.waitForInteractionResponse(ix, {
					nth: 1,
					timeout: 8_000,
				});
				await waitForBot(t.discord);
				const responses = t.discord.interactionResponses.get(ix.id)!;
				expect(
					responses.map((r) => [
						r.kind,
						r.type,
						t.discord.redact(r.data?.content ?? ""),
					]),
				).toMatchInlineSnapshot(`
					[
					  [
					    "callback",
					    6,
					    "",
					  ],
					  [
					    "followup",
					    undefined,
					    "<:error:0> That took too long. Try again.",
					  ],
					]
				`);
			} finally {
				t.discord.slowRoutes.delete(ROUTES.getMessage);
			}
		});

		it("the message was deleted before Edit was pressed", async () => {
			const s = setup();
			const { msg, prompt, button } = await editPrompt(s);
			t.discord.userDeletes(msg);
			const r = await pressEdit(prompt, s.owner, button.custom_id);
			expect(t.discord.redact(r.data.content)).toBe(
				"<:error:0> That message isn't there anymore.",
			);
		});

		it("a message with only an embed opens an empty editor", async () => {
			const s = setup();
			const embedOnly = t.discord.existingMessage(
				s.general,
				t.discord.botUser,
				"",
			);
			embedOnly.embeds = [{ title: "card" }];
			const { prompt, button } = await editPrompt(s, embedOnly);
			const modal = await pressEdit(prompt, s.owner, button.custom_id);
			expect(modal.type).toBe(9);
			// the label is the Label component's
			expect(modal.data.components[0].label).toBe("Message");
			expect(inputsOf(modal)[0]).toEqual({
				type: 4,
				custom_id: "value",
				style: 2,
				min_length: 1,
				max_length: 4000,
				required: true,
			});
		});

		it("a fancy message of mine that isn't a design (a closed ticket's notice) doesn't open", async () => {
			const s = setup();
			const notice = t.discord.existingMessage(
				s.general,
				t.discord.botUser,
				"",
			);
			// a section whose button isn't a link: Reopen
			notice.flags = 1 << 15;
			notice.components = [
				{
					type: 17,
					components: [
						{
							type: 9,
							components: [
								{ type: 10, content: "Ticket closed." },
							],
							accessory: {
								type: 2,
								style: 2,
								label: "Reopen",
								custom_id: "TICKET_REOPEN",
							},
						},
					],
				},
			];
			const { prompt, button } = await editPrompt(s, notice);
			const r = await pressEdit(prompt, s.owner, button.custom_id);
			expect(r.type).toBe(4);
			expect(t.discord.redact(r.data.content)).toMatchInlineSnapshot(
				`"<:error:0> That message can't be opened as a design: Buttons in a design can only be links, or inter·punct's own blocks from the editor. inter·punct doesn't know what another button would do."`,
			);
		});

		it("a design too big for the message's own buttons isn't saved", async () => {
			const s = setup();
			const panel = t.discord.existingMessage(
				s.general,
				t.discord.botUser,
				"",
			);
			// a fancy message with five role buttons
			const cool = s.guild.addRole("cool");
			panel.flags = 1 << 15;
			panel.components = [
				{ type: 10, content: "Pick a role" },
				{
					type: 1,
					components: Array.from({ length: 5 }, (_, i) => ({
						type: 2,
						style: 2,
						label: `Cool ${i + 1}`,
						custom_id: `#${i}#GRANTROLE|${cool.id}|${s.owner.id}`,
					})),
				},
			];
			const before = structuredClone(panel.components);
			const { prompt, button } = await editPrompt(s, panel);
			// a design from the website: 38 lines of text, as many parts as fit alone
			const code = designCode(
				Array.from({ length: 38 }, (_, i) => ({
					type: 10 as const,
					content: `Line ${i + 1}`,
				})),
			);
			const r = await submit(s, prompt, s.owner, button.custom_id, code);
			expect(t.discord.redact(r.data.content)).toMatchInlineSnapshot(
				`"<:error:0> That design and inter·punct's buttons on the message are too many parts for one message. Make the design smaller."`,
			);
			expect(panel.components).toEqual(before);
		});

		it("someone else's message is refused", async () => {
			const s = setup();
			const theirs = t.discord.existingMessage(
				s.general,
				s.member,
				"my message",
			);
			const { prompt, button } = await editPrompt(s, theirs);
			const r = await pressEdit(prompt, s.owner, button.custom_id);
			expect(t.discord.redact(r.data.content)).toBe(
				"<:error:0> That message was sent by <@<user:member>>, but inter·punct can only edit its own messages.",
			);
		});
	});

	it("the old commands say where they went, in a server or a DM, whatever follows them", async () => {
		const s = setup();
		t.discord.deliverGuild(s.guild);
		const msg = t.discord.userSends(s.general, s.owner, "hi");
		const dm = t.discord.dmChannelFor(s.owner);
		const replies: string[] = [];
		for (const [channel, cmd] of [
			[s.general, "ip!sendmsg"],
			[s.general, `ip!editmsg ${linkTo(s.guild, msg)}`],
			[s.general, `ip!updatemsg ${linkTo(s.guild, msg)} MEd1y`],
			[s.general, `ip!viewmsgsource ${linkTo(s.guild, msg)}`],
			[dm, "ip!editmsg"],
		] as const)
			replies.push(...(await run(channel, s.owner, cmd)));
		expect(replies).toMatchInlineSnapshot(`
			[
			  "\`ip!sendmsg\` has a new home. Use </send:<id>>: it opens a form for the message and the channels.",
			  "\`ip!editmsg\` has a new home. To edit a message inter·punct sent, right-click it (on a phone, hold it), then **Apps** → **Edit message**.",
			  "\`ip!updatemsg\` has a new home. To edit a message inter·punct sent, right-click it (on a phone, hold it), then **Apps** → **Edit message**.",
			  "\`ip!viewmsgsource\` has a new home. To see a message's text with its formatting, right-click it (on a phone, hold it), then **Apps** → **View source**.",
			  "\`editmsg\` has a new home. To edit a message inter·punct sent, right-click it (on a phone, hold it), then **Apps** → **Edit message**.",
			]
		`);
	});

	it("/msgs is gone: /send is its own command", async () => {
		await t.bot.waitForEvent({ event: "slashCommandsSynced" });
		const names = t.discord.calls
			.filter((c) => c.route === "POST /applications/:app/commands")
			.map((c) => c.body.name);
		expect(names).toContain("send");
		expect(names).not.toContain("msgs");
	});

	describe("View source", () => {
		/** Apps → View source on `msg`, by `user`: the answer. */
		async function viewSource(msg: FakeMessage, user: FakeUser) {
			const start = t.discord.mark();
			const r = await t.discord.waitForInteractionResponse(
				t.discord.messageCommand(msg, user, "View source"),
			);
			const call = t.discord.callsSince(start, (c) =>
				c.route.endsWith("/callback"),
			)[0]!;
			return {
				r,
				text: t.discord.redact(r.data.content ?? ""),
				files: (call.body._files ?? []).map((f: any) => [
					f.filename,
					f.content,
				]),
			};
		}

		it("anyone's message, privately, in a code block to copy", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			const theirs = t.discord.userSends(
				s.general,
				s.owner,
				"some **markdown**",
			);
			const { r, text, files } = await viewSource(theirs, s.member);
			expect(r.data.flags & EPHEMERAL).toBe(EPHEMERAL);
			expect(text).toMatchInlineSnapshot(`
				"The message's text, with its formatting, to copy.
				\`\`\`
				some **markdown**
				\`\`\`"
			`);
			expect(files).toEqual([]);
		});

		it("text too long for a message, or with its own code block, comes as a file", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			const long = t.discord.userSends(
				s.general,
				s.owner,
				"z".repeat(1990),
			);
			expect((await viewSource(long, s.member)).files).toEqual([
				["source.md", "z".repeat(1990)],
			]);
			const fenced = t.discord.userSends(
				s.general,
				s.owner,
				"```js\nx\n```",
			);
			const r = await viewSource(fenced, s.member);
			expect(r.text).toMatchInlineSnapshot(
				`"The message's text, with its formatting, to copy."`,
			);
			expect(r.files).toEqual([["source.md", "```js\nx\n```"]]);
		});

		it("a message with only an embed has no text to show", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			const card = t.discord.existingMessage(
				s.general,
				t.discord.botUser,
				"",
			);
			card.embeds = [{ title: "card" }];
			const { text, files } = await viewSource(card, s.member);
			expect(text).toMatchInlineSnapshot(
				`"This message has no text, only embeds or files."`,
			);
			expect(files).toEqual([]);
		});

		it("a fancy message of mine: its design code, and the editor link", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			const fancy = t.discord.existingMessage(
				s.general,
				t.discord.botUser,
				"",
			);
			fancy.flags = 1 << 15;
			fancy.components = [
				{
					type: 17,
					components: [{ type: 10, content: "## Rules\nBe nice." }],
				},
			];
			const { text, r } = await viewSource(fancy, s.member);
			expect(text).toContain(
				"This message is a design. Copy its design code, or open it in the editor.",
			);
			const open = r.data.components[0].components[0];
			expect(open.label).toBe("Open in editor");
			expect(open.url).toMatch(
				/^https:\/\/interpunct\.info\/editor#ipd1\./,
			);
			expect(text).toMatch(/```\nipd1\.[\w-]+\n```$/);
		});

		it("needs read access to that channel", async () => {
			const s = setup();
			// the bot may read #hidden, the member may not (the bot only gets messages from channels
			// it can see; it doesn't keep other people's messages, so it fetches this one)
			const hidden = s.guild.addChannel("hidden", {
				overwrites: [
					{
						id: s.guild.id,
						type: 0,
						allow: 0n,
						deny: Perm.ViewChannel,
					},
					{
						id: t.discord.botUser.id,
						type: 1,
						allow: Perm.ViewChannel | Perm.ReadMessageHistory,
						deny: 0n,
					},
				],
			});
			t.discord.deliverGuild(s.guild);
			const secret = t.discord.userSends(hidden, s.owner, "secret");
			expect((await viewSource(secret, s.member)).text).toBe(
				"<:error:0> You need the **View Channel** and **Read Message History** permissions in <#<channel:hidden>> to view the source of its messages.",
			);
		});
	});

	describe("the message commands (right-click, Apps)", () => {
		/** Apps → `name` on `msg`, by `user`: the answer. */
		async function apps(msg: FakeMessage, user: FakeUser, name: string) {
			const ix = t.discord.messageCommand(msg, user, name);
			return await t.discord.waitForInteractionResponse(ix);
		}

		it("registers each command for whoever may use it, in servers", async () => {
			await t.bot.waitForEvent({ event: "slashCommandsSynced" });
			const menus = [...t.discord.registeredCommands.values()]
				.filter((c) => c.type === 3 || c.type === 2)
				.map((c) => [
					c.type === 3 ? "message" : "user",
					c.name,
					c.default_member_permissions,
					c.contexts,
					c.description,
				]);
			expect(menus).toMatchInlineSnapshot(`
				[
				  [
				    "message",
				    "Save as reply",
				    "32",
				    [
				      0,
				    ],
				    "",
				  ],
				  [
				    "message",
				    "Answer with saved reply",
				    null,
				    [
				      0,
				    ],
				    "",
				  ],
				  [
				    "message",
				    "Remind me about this",
				    null,
				    [
				      0,
				    ],
				    "",
				  ],
				  [
				    "message",
				    "Edit role buttons",
				    "32",
				    [
				      0,
				    ],
				    "",
				  ],
				  [
				    "message",
				    "Edit message",
				    "8192",
				    [
				      0,
				    ],
				    "",
				  ],
				  [
				    "message",
				    "View source",
				    null,
				    [
				      0,
				    ],
				    "",
				  ],
				  [
				    "message",
				    "Delete from here down",
				    "8192",
				    [
				      0,
				    ],
				    "",
				  ],
				  [
				    "message",
				    "Give rank",
				    null,
				    [
				      0,
				    ],
				    "",
				  ],
				  [
				    "user",
				    "User info",
				    null,
				    [
				      0,
				    ],
				    "",
				  ],
				  [
				    "user",
				    "Challenge to a game",
				    null,
				    [
				      0,
				    ],
				    "",
				  ],
				  [
				    "user",
				    "Give rank",
				    null,
				    [
				      0,
				    ],
				    "",
				  ],
				]
			`);
		});

		it("Edit message on my message opens the modal, and the submit edits", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			await run(s.general, s.owner, "ip!snek");
			const msg = t.discord.botMessagesIn(s.general).at(-1)!;
			const modal = await apps(msg, s.owner, "Edit message");
			expect(modal.type).toBe(9);
			expect(modal.data.custom_id).toMatch(
				new RegExp(`^EDITMSG\\|${s.general.id}\\|${msg.id}\\|~~f\\w+$`),
			);
			expect(inputsOf(modal)[0]!.value).toBe(msg.content);
			const ix = t.discord.submitModal(
				s.general,
				s.owner,
				modal.data.custom_id,
				"edited from Apps",
			);
			const done = await t.discord.waitForInteractionResponse(ix);
			expect(t.discord.redact(done.data.content)).toBe(
				"<:success:0> Message edited.",
			);
			expect(msg.content).toBe("edited from Apps");
		});

		it("says why when it doesn't apply: someone else's message, no Manage Messages", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			const theirs = t.discord.userSends(
				s.general,
				s.member,
				"some **markdown**",
			);
			await run(s.general, s.owner, "ip!snek");
			const mine = t.discord.botMessagesIn(s.general).at(-1)!;
			const answers = [
				await apps(theirs, s.owner, "Edit message"),
				await apps(mine, s.member, "Edit message"),
			].map((r) => [
				r.data.flags & EPHEMERAL,
				t.discord.redact(r.data.content),
			]);
			expect(answers).toMatchInlineSnapshot(`
				[
				  [
				    64,
				    "<:error:0> That message was sent by <@<user:member>>, but inter·punct can only edit its own messages.",
				  ],
				  [
				    64,
				    "<:error:0> You need the **Manage Messages** permission in this channel to use **Edit message**.",
				  ],
				]
			`);

			const r = await apps(theirs, s.member, "View source");
			expect(t.discord.redact(r.data.content)).toContain(
				"```\nsome **markdown**\n```",
			);
			expect(r.data.flags & EPHEMERAL).toBe(EPHEMERAL);
		});

		it("a message the bot can't fetch any more", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			const theirs = t.discord.userSends(s.general, s.member, "hi");
			t.discord.userDeletes(theirs);
			const r = await apps(theirs, s.owner, "View source");
			expect([r.type, r.data.flags, t.discord.redact(r.data.content)])
				.toMatchInlineSnapshot(`
					[
					  4,
					  64,
					  "<:error:0> Couldn't find that message.",
					]
				`);
		});

		it("the old single command, still in a member's Apps until Discord catches up, says it's gone", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			const theirs = t.discord.userSends(s.general, s.member, "hi");
			const r = await apps(theirs, s.owner, "interpunct");
			expect([r.data.flags, t.discord.redact(r.data.content)])
				.toMatchInlineSnapshot(`
					[
					  64,
					  "<:error:0> This command no longer exists. To see the commands, use </help:<id>>.",
					]
				`);
		});

		it("an old menu's buttons: an unknown action, a deleted message", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			const theirs = t.discord.userSends(s.general, s.member, "hi");
			// a menu from a version with an action this one doesn't have, and one whose
			// message was deleted since
			const ids = [
				`MSGACT|nope|${s.general.id}|${theirs.id}`,
				`MSGACT|source|${s.general.id}|123456789012345678`,
			];
			const menuMessage = t.discord.botMessageWith(s.general, ids);
			const replies: string[] = [];
			for (const id of ids) {
				const ix = t.discord.clickButton(menuMessage, s.owner, id);
				const r = await t.discord.waitForInteractionResponse(ix);
				replies.push(t.discord.redact(r.data.content));
			}
			expect(replies).toMatchInlineSnapshot(`
				[
				  "<:error:0> That action is no longer available.",
				  "<:error:0> That message isn't there anymore.",
				]
			`);
		});

		it("an old menu's button checks the permission as it is now", async () => {
			const s = setup();
			const modRole = s.guild.addRole("mod", Perm.ManageMessages);
			const mod = t.discord.createUser("mod");
			s.guild.addMember(mod, [modRole]);
			t.discord.deliverGuild(s.guild);
			await run(s.general, s.owner, "ip!snek");
			const msg = t.discord.botMessagesIn(s.general).at(-1)!;
			const id = `MSGACT|edit|${s.general.id}|${msg.id}`;
			const old = t.discord.botMessageWith(s.general, [id]);
			s.guild.setRolePermissions(modRole, 0n);
			s.guild.everyone.permissions &= ~Perm.ManageMessages;
			const r = await t.discord.waitForInteractionResponse(
				t.discord.clickButton(old, mod, id),
			);
			expect(r.type).toBe(4);
			expect(t.discord.redact(r.data.content)).toMatchInlineSnapshot(
				`"<:error:0> You need the **Manage Messages** permission in this channel to use **Edit message**."`,
			);
		});
	});

	// ---------------------------------------------------------------- old buttons, other servers

	describe("buttons and modals posted before the port", () => {
		/** A bot message in s.general (ip!snek). */
		async function botMessage(s: ReturnType<typeof setup>) {
			t.discord.deliverGuild(s.guild);
			await run(s.general, s.owner, "ip!snek");
			return t.discord.botMessagesIn(s.general).at(-1)!;
		}

		it("main's custom_ids (no #n# position) still work: SENDMSG, EDITMSG|…, MSGACT|…", async () => {
			const s = setup();
			const msg = await botMessage(s);
			const edit = `EDITMSG|${s.general.id}|${msg.id}`;
			// messages an older version posted with these buttons
			const old = t.discord.botMessageWith(s.general, [
				"SENDMSG",
				edit,
				`MSGACT|edit|${s.general.id}|${msg.id}`,
				`MSGACT|source|${s.general.id}|${msg.id}`,
			]);
			const answers: unknown[] = [];

			// the Write button and its modal
			let r = await t.discord.waitForInteractionResponse(
				t.discord.clickButton(old, s.owner, "SENDMSG"),
			);
			answers.push([r.type, r.data.custom_id]);
			let start = t.discord.mark();
			r = await t.discord.waitForInteractionResponse(
				t.discord.submitModal(s.general, s.owner, "SENDMSG", "hi"),
			);
			answers.push([r.type, t.discord.redact(r.data.content)]);
			answers.push(
				t.discord
					.callsSince(start, (c) => c.route === ROUTES.postMessage)
					.map((c) => c.body.content),
			);

			// the Edit button and its modal
			r = await t.discord.waitForInteractionResponse(
				t.discord.clickButton(old, s.owner, edit),
			);
			answers.push([r.type, r.data.custom_id.startsWith(edit + "|~~f")]);
			start = t.discord.mark();
			r = await t.discord.waitForInteractionResponse(
				t.discord.submitModal(s.general, s.owner, edit, "edited", msg),
			);
			answers.push([r.type, t.discord.redact(r.data.content)]);
			answers.push(
				t.discord
					.callsSince(start, (c) => c.route === ROUTES.editMessage)
					.map((c) => c.body.content),
			);

			// the menu's buttons
			r = await t.discord.waitForInteractionResponse(
				t.discord.clickButton(
					old,
					s.owner,
					`MSGACT|edit|${s.general.id}|${msg.id}`,
				),
			);
			answers.push([r.type, r.data.custom_id.startsWith(edit + "|~~f")]);
			r = await t.discord.waitForInteractionResponse(
				t.discord.clickButton(
					old,
					s.owner,
					`MSGACT|source|${s.general.id}|${msg.id}`,
				),
			);
			answers.push([
				r.type,
				r.data.flags & EPHEMERAL,
				t.discord.redact(r.data.content),
			]);
			expect(answers).toEqual([
				[9, expect.stringMatching(/^SENDMSG\|~~f\w+$/)],
				[4, "<:success:0> Sent in <#<channel:general>>."],
				["hi"],
				[9, true],
				[4, "<:success:0> Message edited."],
				["edited"],
				[9, true],
				[4, EPHEMERAL, expect.stringContaining("```\nedited\n```")],
			]);
		});
	});
});
