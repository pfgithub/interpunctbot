// The command framework (src/bot/framework) end to end, through its test-only feature
// (tests/fixtures/features/fwtest, given to the bot with `extraFeatures`): one command with both
// forms, permissions, argument errors, a persistent element (buttons, a select, a modal,
// across a restart), a stateless route, errors, a deferred answer, pings and the usage
// counters' names.

import { describe, expect, it, vi } from "vitest";
import { useBot } from "../harness/bot";
import { idOf } from "../harness/layout";
import { sleep } from "../../src/lib/sleep";
import { FWTEST_PICTURE } from "../fixtures/features/fwtest";
import {
	Perm,
	type FakeChannel,
	type FakeMessage,
	type FakeUser,
} from "../../sim/fake-discord";

type Component = {
	type: number;
	custom_id?: string;
	label?: string;
	options?: unknown[];
};
const componentsOf = (m: FakeMessage | { components?: unknown[] }) =>
	((m.components ?? []) as { components: Component[] }[]).flatMap(
		(r) => r.components,
	);

describe("command framework", () => {
	const t = useBot({
		extraFeatures: ["test"],
		env: { INTERPUNCT_USAGE_FLUSH_SECONDS: "1" },
	});

	function setup() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const other = guild.addChannel("other");
		const member = guild.addUser("member");
		t.discord.deliverGuild(guild);
		return { guild, general, other, member, owner: guild.owner };
	}

	async function text(channel: FakeChannel, user: FakeUser, content: string) {
		const start = t.discord.mark();
		t.discord.userSends(channel, user, content);
		const reply = await t.discord.waitForBotMessage(channel, {
			after: start,
		});
		return t.discord.redact(reply.body.content as string);
	}

	async function slash(
		channel: FakeChannel,
		user: FakeUser,
		path: string[],
		options: unknown[] = [],
		resolved?: unknown,
	) {
		let opts = options;
		for (const sub of path.slice(1).reverse())
			opts = [
				{
					type: sub === path[path.length - 1] ? 1 : 2,
					name: sub,
					options: opts,
				},
			];
		const ix = t.discord.slashCommand(
			channel,
			user,
			path[0]!,
			opts,
			resolved,
		);
		return await t.discord.waitForInteractionResponse(ix);
	}

	it("a slash reply with a picture Discord marks as sensitive is deleted", async () => {
		const s = setup();
		t.discord.contentScan.set(FWTEST_PICTURE, 1); // explicit
		const start = t.discord.mark();
		await slash(s.general, s.member, ["fwtest", "picture"]);
		const deleted = await t.discord.waitForCall(
			(c) => c.route === "DELETE /channels/:channel/messages/:message",
			{ after: start },
		);
		expect(deleted.params.channel).toBe(s.general.id);
		// a picture Discord doesn't mark stays
		t.discord.contentScan.set(FWTEST_PICTURE, 0);
		const again = t.discord.mark();
		await slash(s.general, s.member, ["fwtest", "picture"]);
		await sleep(300);
		expect(
			t.discord.callsSince(
				again,
				(c) =>
					c.route === "DELETE /channels/:channel/messages/:message",
			),
		).toEqual([]);
	});

	const channelOption = (c: FakeChannel) => ({
		resolved: {
			channels: { [c.id]: { id: c.id, type: c.type, name: c.name } },
		},
		option: { type: 7, name: "channel", value: c.id },
	});

	it("registers its slash commands with the other features'", () => {
		const fwtest = [...t.discord.registeredCommands.values()].find(
			(c) => c.name === "fwtest",
		);
		expect(fwtest.description).toBe("Framework test commands");
		expect(
			fwtest.options.map((o: { name: string }) => o.name).sort(),
		).toEqual(
			[
				"counter",
				"crash",
				"echo",
				"fail",
				"perms",
				"picture",
				"ping",
				"post",
				"save",
				"slow",
			].sort(),
		);
		const perms = fwtest.options.find(
			(o: { name: string }) => o.name === "perms",
		);
		expect(perms).toMatchObject({
			type: 2,
			description: "Permission checks",
			options: [
				{
					type: 1,
					name: "channel",
					description: "Checks permissions in a channel.",
					options: [
						{ type: 7, name: "channel", required: true },
						{
							type: 3,
							name: "time",
							required: true,
							autocomplete: true,
						},
					],
				},
			],
		});
		// the other features' commands are still registered
		expect(
			[...t.discord.registeredCommands.values()].some(
				(c) => c.name === "ping",
			),
		).toBe(true);
	});

	it("one definition answers text and slash, with escaped text", async () => {
		const s = setup();
		expect(await text(s.general, s.member, "ip!fwtest echo *hi*")).toBe(
			"<@<user:member>>, \\*hi\\*, said text",
		);
		expect(await text(s.general, s.member, "ip!fwtest say hey")).toBe(
			"<@<user:member>>, hey, said text",
		);
		const res = await slash(
			s.general,
			s.member,
			["fwtest", "echo"],
			[{ type: 3, name: "word", value: "_x_" }],
		);
		expect(res).toMatchObject({
			type: 4,
			data: { content: "\\_x\\_, said slash" },
		});
		expect(res.data.flags).toBeUndefined();
	});

	it("text argument errors show the usage", async () => {
		const s = setup();
		expect(await text(s.general, s.member, "ip!fwtest echo"))
			.toMatchInlineSnapshot(`
				"<@<user:member>>, <:error:0> The word is missing.
				This needs a word.
				Usage: \`ip!fwtest echo <word>\`
				[Help: fwtest echo](<https://interpunct.info/help/fwtest/echo>)"
			`);
		expect(await text(s.general, s.member, "ip!fwtest echo a b"))
			.toMatchInlineSnapshot(`
				"<@<user:member>>, <:error:0> There's more after the last option than the command takes.
				Usage: \`ip!fwtest echo <word>\`
				[Help: fwtest echo](<https://interpunct.info/help/fwtest/echo>)"
			`);
		// the same as another feature's command (slowmode)
		expect(await text(s.general, s.owner, "ip!slowmode 5s nowhere"))
			.toMatchInlineSnapshot(`
				"<@<user:owner>>, <:error:0> This needs a channel. Type # and pick the channel, or use its ID.
				Usage: \`ip!slowmode <time> [channel]\`
				For example: \`ip!slowmode 45 minutes\`
				[Help: slowmode](<https://interpunct.info/help/channels/slowmode>)"
			`);
		expect(await text(s.general, s.owner, "ip!fwtest channel nowhere 1h"))
			.toMatchInlineSnapshot(`
				"<@<user:owner>>, <:error:0> This needs a channel. Type # and pick the channel, or use its ID.
				Usage: \`ip!fwtest channel <#channel> <time>\`
				[Help: fwtest channel](<https://interpunct.info/help/fwtest/channel>)"
			`);
		expect(
			await text(
				s.general,
				s.owner,
				`ip!fwtest channel <#${s.other.id}> 5 parsecs`,
			),
		).toMatchInlineSnapshot(`
			"<@<user:owner>>, <:error:0> That isn't a unit of time. Use s, m, h, d, w, mo or y, like 10m.
			Usage: \`ip!fwtest channel <#channel> <time>\`
			[Help: fwtest channel](<https://interpunct.info/help/fwtest/channel>)"
		`);
	});

	it("checks the runner's and the bot's permissions, in the channel argument too", async () => {
		const s = setup();
		const cmd = `ip!fwtest channel <#${s.other.id}> 1h`;
		expect(await text(s.general, s.member, cmd)).toBe(
			"<@<user:member>>, <:error:0> You need the **Manage Server** permission to use </fwtest perms channel:<id>>.",
		);
		expect(await text(s.general, s.owner, cmd)).toBe(
			"<@<user:owner>>, <#<channel:other>> 3600000ms",
		);
		const botRole = s.guild.botRole;
		s.other.permission_overwrites.push({
			id: botRole.id,
			type: 0,
			allow: 0n,
			deny: Perm.ManageMessages,
		});
		t.discord.dispatch("CHANNEL_UPDATE", {
			id: s.other.id,
			guild_id: s.guild.id,
			type: 0,
			name: s.other.name,
			permission_overwrites: s.other.permission_overwrites.map((o) => ({
				...o,
				allow: String(o.allow),
				deny: String(o.deny),
			})),
		});
		expect(await text(s.general, s.owner, cmd)).toBe(
			"<@<user:owner>>, <:error:0> inter·punct needs the **Manage Messages** permission in <#<channel:other>> to use </fwtest perms channel:<id>>. Give it to inter·punct's role in the channel's permissions, then try again.",
		);
		const { option, resolved } = channelOption(s.other);
		const res = await slash(
			s.general,
			s.owner,
			["fwtest", "perms", "channel"],
			[option, { type: 3, name: "time", value: "1h" }],
			resolved,
		);
		expect(t.discord.redact(res.data.content)).toBe(
			"<:error:0> inter·punct needs the **Manage Messages** permission in <#<channel:other>> to use </fwtest perms channel:<id>>. Give it to inter·punct's role in the channel's permissions, then try again.",
		);
		expect(res.data.flags).toBe(64);
		const general = channelOption(s.general);
		const ok = await slash(
			s.general,
			s.owner,
			["fwtest", "perms", "channel"],
			[general.option, { type: 3, name: "time", value: "2min 3s" }],
			general.resolved,
		);
		expect(t.discord.redact(ok.data.content)).toBe(
			"<#<channel:general>> 123000ms",
		);
	});

	it("suggests durations while one is typed", async () => {
		const s = setup();
		const ix = t.discord.autocomplete(s.general, s.owner, "fwtest", [
			{
				type: 2,
				name: "perms",
				options: [
					{
						type: 1,
						name: "channel",
						options: [
							{
								type: 3,
								name: "time",
								value: "5",
								focused: true,
							},
						],
					},
				],
			},
		]);
		const res = await t.discord.waitForInteractionResponse(ix);
		expect(res).toMatchObject({
			type: 8,
			data: {
				choices: ["5sec", "5min", "5hr"].map((c) => ({
					name: c,
					value: c,
				})),
			},
		});
	});

	it("a persistent element: buttons and a modal update its stored state", async () => {
		const s = setup();
		expect(await text(s.general, s.member, "ip!fwtest counter")).toBe(
			"<@<user:member>>, **Count**: 0",
		);
		const msg = t.discord.botMessagesIn(s.general).at(-1)!;
		const first = idOf(msg, "+1");
		// each custom_id starts with its position in the message
		expect(first).toMatch(/^#0#E\|FWCOUNT\|[0-9a-z]+\|0\|a$/);
		const inert = componentsOf(msg)
			.filter((c) => c.label === "·")
			.map((c) => c.custom_id!);
		expect(inert).toHaveLength(2);
		expect(inert[0]).not.toBe(inert[1]);
		expect(inert[0]!.replace(/^#.+?#/, "")).toBe(
			inert[1]!.replace(/^#.+?#/, ""),
		);

		const click = async (user: FakeUser, id: string, shown = msg) =>
			await t.discord.waitForInteractionResponse(
				t.discord.clickButton(shown, user, id),
			);
		// the owner's client still shows this render after the member's press
		const ownersView = t.discord.olderRender(msg);
		expect(await click(s.member, first)).toMatchObject({
			type: 7,
			data: { content: "**Count**: 1" },
		});
		// the old render's buttons redraw the current state, and change nothing
		expect(await click(s.owner, first, ownersView)).toMatchObject({
			type: 7,
			data: { content: "**Count**: 1" },
		});
		// a press that changes nothing is only acknowledged
		expect(await click(s.member, idOf(msg, "·"))).toMatchObject({
			type: 6,
		});
		expect(await click(s.member, idOf(msg, "Step 5"))).toMatchObject({
			type: 7,
			data: { content: "**Count**: 1" },
		});
		expect(await click(s.owner, idOf(msg, "+5"))).toMatchObject({
			data: { content: "**Count**: 6" },
		});
		expect(await click(s.owner, idOf(msg, "Peek"))).toMatchObject({
			type: 4,
			data: { content: "It's 6.", flags: 64 },
		});

		const opened = await click(s.member, idOf(msg, "Rename"));
		expect(opened).toMatchObject({
			type: 9,
			data: {
				title: "Rename",
				components: [
					{
						type: 18,
						label: "Name",
						component: { type: 4, value: "Count" },
					},
				],
			},
		});
		const submit = t.discord.submitModal(
			s.general,
			s.member,
			opened.data.custom_id,
			"Total",
			msg,
		);
		expect(
			await t.discord.waitForInteractionResponse(submit),
		).toMatchObject({ type: 7, data: { content: "**Total**: 6" } });
		expect(
			await t.discord.waitForInteractionResponse(submit, { nth: 1 }),
		).toMatchObject({
			kind: "followup",
			data: { content: "Renamed.", flags: 64 },
		});

		const rows = await t.bot.query<{ kind: string; stage: number }>(
			"select kind, stage from elements order by id desc limit 1",
		);
		expect(rows[0]).toMatchObject({ kind: "FWCOUNT" });
		expect(Number(rows[0]!.stage)).toBe(4);
	});

	it("an element's buttons still work after a restart", async () => {
		const s = setup();
		await text(s.general, s.member, "ip!fwtest counter");
		const msg = t.discord.botMessagesIn(s.general).at(-1)!;
		await t.bot.restart();
		const res = await t.discord.waitForInteractionResponse(
			t.discord.clickButton(msg, s.member, idOf(msg, "+1")),
		);
		expect(res).toMatchObject({
			type: 7,
			data: { content: "**Count**: 1" },
		});
	});

	it("a press on a deleted element says it no longer exists", async () => {
		const s = setup();
		await text(s.general, s.member, "ip!fwtest counter");
		const msg = t.discord.botMessagesIn(s.general).at(-1)!;
		const id = idOf(msg, "+1");
		const rowId = parseInt(id.replace(/^#.+?#/, "").split("|")[2]!, 36);
		await t.bot.query("delete from elements where id = ?", [rowId]);
		const res = await t.discord.waitForInteractionResponse(
			t.discord.clickButton(msg, s.member, id),
		);
		expect(res.data.content).toBe(
			"<:error:0> These buttons stopped working because nobody used them for 90 days. Use the command again to get new ones.",
		);
	});

	it("a route checks the presser's permissions and can post elsewhere", async () => {
		const s = setup();
		await text(s.general, s.member, `ip!fwtest post <#${s.other.id}>`);
		const msg = t.discord.botMessagesIn(s.general).at(-1)!;
		const id = idOf(msg, "Post");
		expect(t.discord.redact(id)).toBe("#0#FWPOST|<channel:other>");

		const denied = await t.discord.waitForInteractionResponse(
			t.discord.clickButton(msg, s.member, id),
		);
		expect(denied.data).toMatchObject({
			content:
				"<:error:0> You need the **Manage Messages** permission in this channel to do that.",
			flags: 64,
		});

		const start = t.discord.mark();
		const ok = await t.discord.waitForInteractionResponse(
			t.discord.clickButton(msg, s.owner, id),
		);
		expect(ok.data).toMatchObject({ content: "Posted.", flags: 64 });
		const posted = await t.discord.waitForBotMessage(s.other, {
			after: start,
		});
		expect(t.discord.redact(posted.body)).toMatchObject({
			content: "Posted by <@<user:owner>>",
			allowed_mentions: { parse: [], users: [], roles: [] },
		});
	});

	it("user errors and internal errors, in each style", async () => {
		t.bot.allowErrorLogs();
		const s = setup();
		const fail = await slash(s.general, s.member, ["fwtest", "fail"]);
		expect(fail.data).toMatchObject({
			content: "<:error:0> That didn't work.",
			flags: 64,
		});
		expect(await text(s.general, s.member, "ip!fwtest fail")).toBe(
			"<@<user:member>>, <:error:0> That didn't work.",
		);

		const crash = await slash(s.general, s.member, ["fwtest", "crash"]);
		expect(crash.data).toMatchObject({
			content: expect.stringContaining(
				"<:error:0> Something went wrong on inter·punct's side",
			),
			flags: 64,
		});
		expect(
			(await text(s.general, s.member, "ip!fwtest crash")).replace(
				/`[0-9a-z]+`/g,
				"`<code>`",
			),
		).toMatchInlineSnapshot(
			`"<@<user:member>>, <:error:0> Something went wrong on inter·punct's side, and it couldn't finish that. Try again in a minute. If it happens again, tell the support server this code: \`<code>\`. [Support server](<https://interpunct.info/support>)"`,
		);
		// one report per surface (the stacks differ), written after the reply
		await vi.waitFor(async () => {
			const reports = await t.bot.query<{
				source: string;
				guild_id: string;
			}>(
				"select source, guild_id from error_reports where guild_id = ?",
				[s.guild.id],
			);
			expect(new Set(reports.map((r) => r.source))).toEqual(
				new Set(["cmd:fwtest crash"]),
			);
		});
	});

	it("a thrown object that isn't an Error is reported with its JSON", async () => {
		t.bot.allowErrorLogs();
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const member = guild.addUser("member");
		t.discord.deliverGuild(guild);
		await text(general, member, "ip!fwtest throwobject");
		await vi.waitFor(async () => {
			const reports = await t.bot.query<{
				message: string;
				stack: string;
			}>("select message, stack from error_reports where guild_id = ?", [
				guild.id,
			]);
			expect(reports).toEqual([
				{ message: 'non-Error object: {"code":5}', stack: "" },
			]);
		});
	});

	it("text errors follow the guild's commandErrors setting", async () => {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const member = guild.addUser("member");
		await t.bot.query(
			"insert into guilds (id, prefix, command_errors) values (?, 'ip!', 'never')",
			[guild.id],
		);
		t.discord.deliverGuild(guild);
		const start = t.discord.mark();
		const failed = t.discord.userSends(general, member, "ip!fwtest fail");
		t.discord.userSends(general, member, "ip!fwtest echo after");
		const reply = await t.discord.waitForBotMessage(general, {
			after: start,
		});
		expect(t.discord.redact(reply.body.content)).toBe(
			"<@<user:member>>, after, said text",
		);
		// the hidden error's only sign: ❌ on the member's message
		await t.discord.waitForCall(
			(c) =>
				c.route.endsWith("/reactions/:emoji/@me") &&
				c.params.message === failed.id,
			{ after: start },
		);
		expect(failed.reactions.map((r) => r.emoji)).toEqual(["❌"]);
	});

	it("a success tone looks like Info.success on both surfaces", async () => {
		const s = setup();
		expect(await text(s.general, s.member, "ip!fwtest save")).toBe(
			"<@<user:member>>, <:success:0> Saved.",
		);
		const res = await slash(s.general, s.member, ["fwtest", "save"]);
		expect(res.data.content).toBe("<:success:0> Saved.");
	});

	it("a deferred answer replaces the thinking message", async () => {
		const s = setup();
		const ix = t.discord.slashCommand(s.general, s.member, "fwtest", [
			{ type: 1, name: "slow", options: [] },
		]);
		expect(await t.discord.waitForInteractionResponse(ix)).toMatchObject({
			type: 5,
			data: { flags: 64 },
		});
		expect(
			await t.discord.waitForInteractionResponse(ix, { nth: 1 }),
		).toMatchObject({
			kind: "edit_original",
			data: { content: "Done thinking." },
		});
	});

	it("pings only whom a mention asks to ping", async () => {
		const s = setup();
		const res = await slash(
			s.general,
			s.owner,
			["fwtest", "ping"],
			[{ type: 6, name: "user", value: s.member.id }],
			{ users: { [s.member.id]: s.member } },
		);
		expect(t.discord.redact(res.data)).toMatchObject({
			content: "Hello <@<user:member>>",
			allowed_mentions: {
				parse: [],
				users: ["<user:member>"],
				roles: [],
			},
		});
	});

	it("counts usage under its stable metric names", async () => {
		const s = setup();
		await text(s.general, s.member, "ip!fwtest say x");
		await slash(
			s.general,
			s.member,
			["fwtest", "echo"],
			[{ type: 3, name: "word", value: "x" }],
		);
		await text(s.general, s.member, "ip!fwtest counter");
		const msg = t.discord.botMessagesIn(s.general).at(-1)!;
		await t.discord.waitForInteractionResponse(
			t.discord.clickButton(msg, s.member, idOf(msg, "+1")),
		);
		const key = (k: string) =>
			t.bot.query<{ count: number }>(
				"select sum(count) as count from usage_daily where metric = 'command' and key = ?",
				[k],
			);
		for (const k of [
			"prefix_default|fwtest echo",
			"slash|/fwtest echo",
			"prefix_default|fwtest counter",
			"component|FWCOUNT",
		]) {
			await expect
				.poll(async () => Number((await key(k))[0]!.count), {
					timeout: 5000,
				})
				.toBeGreaterThan(0);
		}
	});
});
