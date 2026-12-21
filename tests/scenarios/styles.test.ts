// `ip!styles` (src/bot/features/styles): the hidden fun command that posts one sample
// of every message feature for the owner to copy Discord's styling from. One test per
// topic: the command posts every sample, Discord (the fake) accepts each message, and the
// samples' buttons, selects and forms answer.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { idOf } from "../harness/layout";
import { ROUTES } from "../../sim/fake-discord/route-names";
import { Perm, type FakeMessage } from "../../sim/fake-discord";
import { waitForBot } from "../../sim/fake-discord/waiting";

const V2 = 1 << 15;
const EPHEMERAL = 1 << 6;

type Component = {
	type: number;
	custom_id?: string;
	label?: string;
	content?: string;
	style?: number;
	disabled?: boolean;
	url?: string;
	components?: Component[];
	component?: Component;
	accessory?: Component;
	items?: { media: { url: string }; spoiler?: boolean }[];
	default_values?: unknown[];
	spoiler?: boolean;
	accent_color?: number;
};

/** Every component of a message or modal, nested ones included. */
function all(list: Component[]): Component[] {
	return list.flatMap((c) => [
		c,
		...all(c.components ?? []),
		...(c.component ? [c.component] : []),
		...(c.accessory ? [c.accessory] : []),
	]);
}
const components = (m: { components: unknown[] }) =>
	all(m.components as Component[]);
const texts = (m: { components: unknown[] }) =>
	components(m)
		.filter((c) => c.type === 10)
		.map((c) => c.content!);

describe("styles: samples of every message feature", () => {
	const t = useBot();

	/** `fun: false` is stored before the guild is delivered (it's set in /settings → General). */
	async function setup(opts: { fun?: false } = {}) {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const role = guild.addRole("Moderators");
		const member = guild.addUser("member");
		if (opts.fun === false)
			await t.bot.query(
				"insert into guilds (id, prefix, fun_enabled) values (?, 'ip!', false)",
				[guild.id],
			);
		t.discord.deliverGuild(guild);
		return { guild, general, role, member, owner: guild.owner };
	}
	type Setup = Awaited<ReturnType<typeof setup>>;

	/** Sends the command, waits for it to finish, and checks it posted `count` messages; returns them in order. */
	async function post(s: Setup, cmd: string, count: number) {
		const start = t.discord.mark();
		const user = t.discord.userSends(s.general, s.owner, cmd);
		const posted = () =>
			t.discord.callsSince(
				start,
				(c) =>
					c.route === ROUTES.postMessage &&
					c.params.channel === s.general.id,
			);
		// the command has run to the end: every sample is posted
		await t.discord.barrier(s.general, 15_000);
		expect(posted().every((c) => c.status === 200)).toBe(true);
		expect(posted()).toHaveLength(count);
		const msgs = t.discord
			.botMessagesIn(s.general)
			.filter((m) => BigInt(m.id) > BigInt(user.id));
		expect(msgs).toHaveLength(count);
		return { msgs, calls: posted(), user };
	}

	/** Posts each of the topic's `count` samples, one command each: their messages in order. */
	async function postAll(s: Setup, topic: string, count: number) {
		const posted = { msgs: [] as FakeMessage[], calls: [] as any[] };
		for (let n = 1; n <= count; n++) {
			const one = await post(s, `ip!styles ${topic} ${n}`, 1);
			posted.msgs.push(...one.msgs);
			posted.calls.push(...one.calls);
		}
		return posted;
	}

	async function press(
		s: Setup,
		m: FakeMessage,
		label: string,
		by = s.owner,
	) {
		const ix = t.discord.clickButton(m, by, idOf(m, label));
		return { ix, r: await t.discord.waitForInteractionResponse(ix) };
	}

	it("without a topic, lists the topics; not a slash command; usage errors and fun off as any command", async () => {
		const s = await setup();
		const { msgs } = await post(s, "ip!styles", 1);
		expect(msgs[0]!.content).toContain("**Message styles**");
		for (const topic of [
			"markdown",
			"mentions",
			"replies",
			"embeds",
			"buttons",
			"layouts",
			"interactions",
			"games",
			"errors",
		])
			expect(msgs[0]!.content).toContain("`ip!styles " + topic + "`");
		expect(
			[...t.discord.registeredCommands.values()].map((c) => c.name),
		).not.toContain("styles");

		// an unknown topic is the framework's usage error
		const bad = await post(s, "ip!styles oops", 1);
		expect(bad.msgs[0]!.content).toContain(
			"Expected markdown | mentions | replies",
		);
		expect(bad.msgs[0]!.content).toContain("<:error:");

		const other = await post(s, "ip!styles markdown internal", 1);
		expect(other.msgs[0]!.content).toContain(
			"Only the errors topic takes an error kind.",
		);

		// a topic lists its samples' commands; a number it doesn't have says how many it has
		const listed = await post(s, "ip!styles embeds", 1);
		for (const n of [1, 2, 3, 4])
			expect(listed.msgs[0]!.content).toContain(
				"`ip!styles embeds " + n + "`",
			);
		expect(listed.msgs[0]!.content).not.toContain("`ip!styles embeds 5`");
		const none = await post(s, "ip!styles embeds 5", 1);
		expect(none.msgs[0]!.content).toContain(
			"The embeds topic has samples 1 to 4.",
		);

		const funOff = await setup({ fun: false });
		const off = await post(funOff, "ip!styles markdown", 1);
		expect(off.msgs[0]!.content).toContain(
			"Fun commands and games are turned off on this server.",
		);
	});

	it("markdown: six samples, the last near 2000 characters", async () => {
		const s = await setup();
		const { msgs } = await postAll(s, "markdown", 6);
		expect(msgs.map((m) => m.content.split("\n")[0])).toEqual([
			"-# styles markdown · 1. headings and subtext",
			"-# styles markdown · 2. bold, italic, underline, strikethrough, inline code, spoilers and links",
			"-# styles markdown · 3. code blocks: with a language, without one, and a diff",
			"-# styles markdown · 4. block quotes: > for one line, >>> for the rest of the message",
			"-# styles markdown · 5. lists: bulleted, numbered and nested",
			"-# styles markdown · 6. a long message, near 2000 characters",
		]);
		expect(msgs[0]!.content).toContain("\n# Heading 1\n## Heading 2");
		expect(msgs[2]!.content).toContain("```ts\n");
		const long = msgs[5]!.content.length;
		expect(long).toBeGreaterThan(1900);
		expect(long).toBeLessThanOrEqual(2000);
	});

	it("mentions: nobody is pinged, every timestamp format, emoji-only messages", async () => {
		const s = await setup();
		const { msgs, calls } = await postAll(s, "mentions", 7);
		for (const c of calls)
			expect(c.body.allowed_mentions).toEqual({
				parse: [],
				users: [],
				roles: [],
			});
		expect(msgs[0]!.content).toContain(`<@&${s.role.id}>`);
		expect(msgs[0]!.content).toContain("@everyone · @here");
		expect(msgs[1]!.content).toMatch(/<\/help:\d+>/);
		expect(msgs[1]!.content).toContain("`/styles`");
		for (const f of "tTdDfFR")
			expect(msgs[2]!.content).toMatch(new RegExp(`<t:\\d+:${f}>`));
		// the bot's application emojis, by name (id 0: the tests don't load them)
		expect(msgs[3]!.content).toContain("<a:loading:0>");
		expect(msgs[3]!.content).toContain("<:ps_00000001:0>"); // paper soccer
		expect(msgs[5]!.content).toBe("🎉🪨📄✂️");
		expect(msgs[6]!.content).toMatch(/^(<:\w+:\d+>){3}$/);
	});

	it("mentions: a server with no role to mention says so", async () => {
		// the bot was added without permissions: Discord gave it no role either
		const guild = t.discord.createGuild({ botRole: false });
		const general = guild.addChannel("general");
		t.discord.deliverGuild(guild);
		const s = { guild, general, owner: guild.owner } as Setup;
		const { msgs } = await post(s, "ip!styles mentions 1", 1);
		expect(t.discord.redact(msgs[0]!.content).split("\n"))
			.toMatchInlineSnapshot(`
			[
			  "-# styles mentions · 1. mentions; none of them pings anyone",
			  "Members: <@<user:owner>> · <@<user:bot>>",
			  "Role: (this server has no role to mention)",
			  "Channel: <#<channel:general>>",
			  "Everyone: @everyone · @here",
			  "In a sentence: <@<user:owner>> asked <@<user:bot>> to post in <#<channel:general>>.",
			]
		`);
	});

	it("replies: replies to the command with and without a ping, an edit, flags, a poll, the markers", async () => {
		const s = await setup();
		const { msgs, calls } = await postAll(s, "replies", 9);
		// each reply is to its own command
		const commands = [...t.discord.messages.values()].filter(
			(m) =>
				m.channel_id === s.general.id &&
				m.content.startsWith("ip!styles replies"),
		);
		expect(calls[0]!.body.message_reference.message_id).toBe(
			commands[0]!.id,
		);
		expect(calls[0]!.body.allowed_mentions.replied_user).toBe(undefined);
		expect(calls[1]!.body.message_reference.message_id).toBe(
			commands[1]!.id,
		);
		expect(calls[1]!.body.allowed_mentions.replied_user).toBe(true);
		expect(msgs[2]!.edited_timestamp).not.toBe(null);
		expect(msgs[2]!.content).toContain("the second version");
		expect(msgs[3]!.flags & (1 << 12)).toBe(1 << 12); // silent
		expect(msgs[4]!.flags & (1 << 2)).toBe(0);
		expect(msgs[5]!.flags & (1 << 2)).toBe(1 << 2); // no previews
		expect(calls[6]!.body.poll.answers).toHaveLength(3);
		expect(msgs[7]!.content).toMatch(
			new RegExp(`^<@${s.owner.id}>, <:warning:\\d+> Saved`),
		);
		expect(msgs[8]!.content).toMatch(
			new RegExp(`^<@${s.owner.id}>, <:success:\\d+> The prefix is now`),
		);
	});

	it("embeds: every field, and smaller ones", async () => {
		const s = await setup();
		const { msgs } = await postAll(s, "embeds", 4);
		const full = msgs[0]!.embeds[0] as Record<string, any>;
		expect(Object.keys(full).sort()).toEqual(
			[
				"author",
				"color",
				"description",
				"fields",
				"footer",
				"image",
				"thumbnail",
				"timestamp",
				"title",
				"url",
			].sort(),
		);
		expect(full.author.icon_url).toMatch(
			/^https:\/\/cdn\.discordapp\.com\//,
		);
		expect(full.fields.map((f: any) => f.inline)).toEqual([
			true,
			true,
			true,
			undefined,
			true,
		]);
		expect(msgs[1]!.embeds).toEqual([
			{
				description:
					"Only a description: compare it with the same text as a message and in a layout.",
			},
		]);
		expect(msgs[3]!.embeds).toHaveLength(2);
	});

	it("buttons: every style and select; presses and choices answer privately", async () => {
		const s = await setup();
		const { msgs } = await postAll(s, "buttons", 3);
		const buttons = components(msgs[0]!).filter((c) => c.type === 2);
		expect(buttons.map((c) => c.style)).toEqual([
			1, 2, 3, 4, 5, 2, 2, 2, 1, 5, 2, 2, 2, 2, 2, 2,
		]);
		expect(buttons.find((c) => c.label?.length === 80)).toBeDefined();
		expect(components(msgs[1]!).map((c) => c.type)).toEqual([
			1, 3, 1, 5, 1, 6, 1, 8, 1, 7,
		]);
		expect(
			components(msgs[1]!).find((c) => c.type === 5)!.default_values,
		).toEqual([{ id: s.owner.id, type: "user" }]);
		expect(components(msgs[2]!).filter((c) => c.disabled).length).toBe(2);

		const { r } = await press(s, msgs[0]!, "Danger", s.member);
		expect(r.type).toBe(4);
		expect(r.data.flags).toBe(EPHEMERAL);
		expect(r.data.content).toBe(
			"You pressed Danger. Only you can see this answer.",
		);

		const roleSelect = components(msgs[1]!).find((c) => c.type === 6)!;
		const ix = t.discord.chooseInSelect(
			msgs[1]!,
			s.member,
			roleSelect.custom_id!,
			[s.role.id],
		);
		const chose = await t.discord.waitForInteractionResponse(ix);
		expect(chose.data.content).toBe(
			`You chose <@&${s.role.id}> in the role select menu.`,
		);
		expect(chose.data.allowed_mentions.roles).toEqual([]);
	});

	it("buttons: each kind of select says what was chosen, nothing included", async () => {
		const s = await setup();
		const { msgs } = await postAll(s, "buttons", 3);
		/** Chooses `values` in the `nth` select of `type` on `m`: the private answer. */
		async function choose(
			m: FakeMessage,
			type: number,
			values: string[],
			resolved?: unknown,
		) {
			const select = components(m).find((c) => c.type === type)!;
			const ix = t.discord.chooseInSelect(
				m,
				s.member,
				select.custom_id!,
				values,
				resolved,
			);
			const r = await t.discord.waitForInteractionResponse(ix);
			return t.discord.redact(r.data.content);
		}
		const user = (id: string) =>
			t.discord.resolvedFor(s.guild, [{ type: 6, value: id }]);
		expect([
			await choose(msgs[1]!, 3, ["apple", "cherry"]),
			await choose(msgs[1]!, 5, [s.member.id], user(s.member.id)),
			await choose(msgs[1]!, 8, [s.general.id]),
			await choose(msgs[1]!, 7, [s.owner.id], user(s.owner.id)),
			// the colors: at least none
			await choose(msgs[2]!, 3, []),
		]).toMatchInlineSnapshot(`
			[
			  "You chose apple, cherry in the string select menu.",
			  "You chose <@<user:member>> in the user select menu.",
			  "You chose <#<channel:general>> in the channel select menu.",
			  "You chose <@<user:owner>> in the mentionable select menu.",
			  "You chose nothing in the string select menu.",
			]
		`);
	});

	it("layouts: components v2 messages that Discord accepts, with working buttons", async () => {
		const s = await setup();
		const { msgs, calls } = await postAll(s, "layouts", 5);
		for (const m of msgs) {
			expect(m.flags & V2).toBe(V2);
			expect(m.content).toBe("");
		}
		const first = components(msgs[0]!);
		expect(first.find((c) => c.type === 17)!.accent_color).toBe(0x5865f2);
		expect(first.filter((c) => c.type === 14)).toHaveLength(5);
		expect(first.filter((c) => c.type === 9)).toHaveLength(3);
		expect(first.filter((c) => c.type === 11)).toHaveLength(1);
		const galleries = components(msgs[1]!).filter((c) => c.type === 12);
		expect(galleries.map((g) => g.items!.length)).toEqual([
			1, 2, 3, 4, 5, 10,
		]);
		for (const g of galleries)
			for (const i of g.items!)
				expect(i.media.url).toMatch(
					/^https:\/\/cdn\.discordapp\.com\//,
				);
		const third = components(msgs[2]!);
		expect(third.filter((c) => c.type === 13)).toHaveLength(2);
		expect(calls[2]!.body.attachments).toHaveLength(2);
		expect(msgs[2]!.attachments).toHaveLength(2);
		expect(third.some((c) => c.type === 17 && c.spoiler)).toBe(true);
		expect(texts(msgs[4]!)).toContain(
			"**Delete the last 25 messages in this channel?**",
		);

		const { r } = await press(s, msgs[4]!, "Delete 25 messages");
		expect(r.data.flags).toBe(EPHEMERAL);
		expect(r.data.content).toContain("You pressed Delete 25 messages.");
		const inside = await press(s, msgs[0]!, "Remove");
		expect(inside.r.data.content).toContain("You pressed Remove.");
	});

	it("interactions: private replies, thinking, updates, follow-ups and three forms", async () => {
		const s = await setup();
		const { msgs } = await post(s, "ip!styles interactions", 1);
		const panel = msgs[0]!;

		const priv = await press(s, panel, "Reply privately");
		expect(priv.r.type).toBe(4);
		expect(priv.r.data.flags).toBe(EPHEMERAL);

		// the thinking and the slow update each take 3 s: they run at the same time, and
		// think's answer is checked once the slow update has been acknowledged
		const think = await press(s, panel, "Think, then reply");
		expect(think.r.type).toBe(5);
		expect(think.r.data.flags ?? 0).toBe(0);

		const thinkPrivately = await press(s, panel, "Think privately");
		expect(thinkPrivately.r.type).toBe(5);
		expect(thinkPrivately.r.data.flags).toBe(EPHEMERAL);

		const updated = await press(s, panel, "Update this message");
		expect(updated.r.type).toBe(7);
		expect(panel.content).toContain("Updated in place 1 time ·");

		const slow = await press(s, panel, "Update slowly");
		expect(slow.r.type).toBe(6); // the framework's acknowledgement after 2 s
		const thought = await t.discord.waitForInteractionResponse(think.ix, {
			nth: 1,
		});
		expect(thought.data.content).toContain("after 3 seconds");
		await t.discord.waitForInteractionResponse(slow.ix, { nth: 1 });
		expect(panel.content).toContain("Updated in place 2 times");

		const follow = await press(s, panel, "Follow up");
		expect(follow.r.type).toBe(7);
		const followUp = await t.discord.waitForInteractionResponse(follow.ix, {
			nth: 1,
		});
		expect(followUp.kind).toBe("followup");
		expect(followUp.data.content).toContain("A follow-up");

		// the three forms: every modal input Discord has
		const opened: Record<string, any> = {};
		for (const form of ["text", "pickers", "choices"]) {
			const { r } = await press(s, panel, "Form: " + form);
			expect(r.type).toBe(9);
			expect(r.data.components.length).toBeLessThanOrEqual(5);
			opened[form] = r.data;
		}
		const inputs = Object.values(opened).flatMap((m) =>
			(m.components as Component[]).map((c) =>
				c.type === 18 ? c.component!.type : c.type,
			),
		);
		// text display, text input, the five selects, file upload, radio group, checkbox
		// group, checkbox, color picker
		expect([...new Set(inputs)].sort((a, b) => a - b)).toEqual([
			3, 4, 5, 6, 7, 8, 10, 19, 21, 22, 23, 28,
		]);
		expect(
			(opened.text.components as Component[])
				.filter((c) => c.type === 18)
				.map((c) => c.component!.style ?? null),
		).toEqual([1, 2, null, null]);

		const ix = t.discord.submitLabelledModal(
			s.general,
			s.owner,
			opened.choices.custom_id,
			{
				size: { type: 21, value: "large" },
				toppings: { type: 22, values: ["cheese", "basil"] },
				remember: { type: 23, value: false },
				color: { type: 28, value: 0x57f287 },
			},
			{ message: panel },
		);
		const submitted = await t.discord.waitForInteractionResponse(ix);
		expect(submitted.type).toBe(7);
		expect(panel.content).toContain("forms sent: 1");
		const answer = await t.discord.waitForInteractionResponse(ix, {
			nth: 1,
		});
		expect(answer.data.flags).toBe(EPHEMERAL);
		expect(answer.data.content).toBe(
			"You sent this form. Only you can see this answer:\n- size: large\n- toppings: cheese, basil\n- remember: not checked\n- color: \\#57F287",
		);
	});

	it("interactions: what a form answers for an empty text, a ticked box and nothing chosen", async () => {
		const s = await setup();
		const { msgs } = await post(s, "ip!styles interactions", 1);
		const panel = msgs[0]!;
		const answers: string[] = [];
		type Fields = Record<
			string,
			{ type: number; value?: unknown; values?: string[] }
		>;
		const filled: [string, Fields][] = [
			[
				"text",
				{
					short: { type: 4, value: "hi" },
					paragraph: { type: 4, value: "" },
					fruit: { type: 3, values: ["apple"] },
					agree: { type: 23, value: true },
				},
			],
			[
				"choices",
				{
					size: { type: 21, value: "small" },
					toppings: { type: 22, values: [] },
					remember: { type: 23, value: true },
					color: { type: 28, value: null },
				},
			],
		];
		for (const [form, fields] of filled) {
			// each form opened from the panel as it is now
			const opened = (await press(s, panel, "Form: " + form)).r.data;
			if (form === "text")
				expect(
					(opened.components as Component[])
						.map((c) => c.component)
						.find((c) => c?.custom_id === "paragraph"),
				).toMatchObject({
					value: "A value filled in when the form opens.",
				});
			const ix = t.discord.submitLabelledModal(
				s.general,
				s.owner,
				opened.custom_id,
				fields,
				{ message: panel },
			);
			const answer = await t.discord.waitForInteractionResponse(ix, {
				nth: 1,
			});
			answers.push(answer.data.content);
		}
		expect(answers).toMatchInlineSnapshot(`
			[
			  "You sent this form. Only you can see this answer:
			- short: hi
			- paragraph: (empty)
			- fruit: apple
			- agree: checked",
			  "You sent this form. Only you can see this answer:
			- size: small
			- toppings: (none)
			- remember: checked
			- color: (none)",
			]
		`);
	});

	it("games: every game's board is a layout, each playable", async () => {
		const s = await setup();
		const { msgs: boards } = await postAll(s, "games", 4);
		for (const b of boards) expect(b.flags & V2).toBe(V2);

		// tic tac toe: the member joins and the game starts
		const ttt = boards[0]!;
		const join = await press(s, ttt, "Join", s.member);
		expect(join.r.type).toBe(7);
		expect(texts(ttt).join("\n")).toContain(
			`It's <@${s.owner.id}>'s turn (X).`,
		);

		// rock paper scissors: another member joins by picking
		const rps = boards[1]!;
		const joined = await press(s, rps, "Rock", s.member);
		expect(joined.r.type).toBe(7);
		expect(texts(rps).join("\n")).toContain(
			`Player 2: <@${s.member.id}>, has picked`,
		);
	});

	it("errors: each error as a press answers it, and as a text command's reply", async () => {
		const s = await setup();
		const { msgs } = await post(s, "ip!styles errors", 1);
		const panel = msgs[0]!;
		expect(panel.content).toContain("`ip!styles errors permission`");

		const emoji = await press(s, panel, "Error");
		expect(emoji.r.data.flags).toBe(EPHEMERAL);
		expect(emoji.r.data.content).toMatch(/^<:error:\d+> There's no rule 7/);
		const perm = await press(s, panel, "Permission error");
		expect(perm.r.data.content).toBe(
			"<:error:0> You need the **Manage Server** permission to change the bot's settings.",
		);
		const internal = await press(s, panel, "Internal error");
		expect(internal.r.data.content).toMatch(
			/^<:error:0> Something went wrong on inter·punct's side, and it couldn't finish that\. .*this code: `\w+`/,
		);
		expect(internal.r.data.flags).toBe(EPHEMERAL);

		// a server where everyone has Manage Server: no one could be refused
		s.guild.setRolePermissions(
			s.guild.everyone,
			s.guild.everyone.permissions | Perm.ManageGuild,
		);
		await waitForBot(t.discord);
		const nobodyRefused = await press(s, panel, "Permission error");
		expect(nobodyRefused.r.data.content).toMatchInlineSnapshot(
			`"Everyone in this server has Manage Server, so there is no permission error to show."`,
		);

		const failure = await post(s, "ip!styles errors failure", 1);
		expect(failure.msgs[0]!.content).toMatch(
			new RegExp(`^<@${s.owner.id}>, <:error:\\d+> There's no rule 7`),
		);
		const text = await post(s, "ip!styles errors internal", 1);
		expect(text.msgs[0]!.content).toMatch(
			/Something went wrong on inter·punct's side, and it couldn't finish that\. .*this code: `\w+`/,
		);
		// a sample: nothing was reported
		const [reports] = await t.bot.query(
			"select count(*) as n from error_reports where guild_id = ?",
			[s.guild.id],
		);
		expect(Number(reports.n)).toBe(0);
		const usage = await post(s, "ip!styles errors oops", 1);
		expect(usage.msgs[0]!.content).toContain(
			"Expected failure | permission | internal, got oops",
		);
	});
});
