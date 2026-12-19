import http from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { storedDeleteRule } from "../harness/features/autodelete";
import { useBot, dbJson } from "../harness/bot";
import {
	channelOption,
	subcommandGroup,
	stringOption,
	subcommand,
} from "../harness/slash-options";
import { sleep } from "../../src/lib/sleep";
import { Perm, type FakeChannel, type FakeUser } from "../../sim/fake-discord";
import { idByLabelOrName, textOf } from "../harness/layout";

const EPHEMERAL = 1 << 6;

/** `<t:1234567890>` style timestamps aren't snowflakes; make them stable too. */
const stableTimes = (s: string) =>
	s.replace(/<t:\d+(:\w)?>/g, (_m, f) => `<t:TIME${f ?? ""}>`);

describe("slash commands", () => {
	const t = useBot();

	/** Fresh guild: owner (admin), a plain member, #general, #auto. */
	function setup(opts: { botPermissions?: bigint } = {}) {
		const guild = t.discord.createGuild({
			botPermissions: opts.botPermissions,
		});
		const general = guild.addChannel("general");
		const auto = guild.addChannel("auto");
		const member = guild.addUser("member");
		t.discord.deliverGuild(guild);
		return { guild, general, auto, member, owner: guild.owner };
	}

	async function run(
		channel: FakeChannel,
		user: FakeUser,
		name: string,
		options: unknown[] = [],
		resolved?: unknown,
	) {
		const ix = t.discord.slashCommand(
			channel,
			user,
			name,
			options,
			resolved,
		);
		return await t.discord.waitForInteractionResponse(ix);
	}

	/** Dispatch a hand-built interaction based on the fake's standard payload. */
	function dispatchRaw(
		type: number,
		channel: FakeChannel,
		user: FakeUser,
		extra: Record<string, unknown>,
	) {
		const ix = {
			...(t.discord as any).interactionBase(type, channel, user),
			...extra,
		};
		t.discord.dispatch("INTERACTION_CREATE", ix);
		return ix;
	}

	// ---------------------------------------------------------------- commands shared by text and slash

	describe("commands with text and slash forms", () => {
		it("/ping replies publicly through the interaction", async () => {
			const s = setup();
			const r = await run(s.general, s.member, "ping");
			expect(t.discord.redact(r)).toMatchInlineSnapshot(`
				{
				  "data": {
				    "allowed_mentions": {
				      "parse": [],
				      "roles": [],
				      "users": [],
				    },
				    "components": [],
				    "content": "Pong!",
				  },
				  "kind": "callback",
				  "type": 4,
				}
			`);
		});

		it("test is a text command only: /test is gone", async () => {
			const s = setup();
			const r = await run(s.general, s.member, "test");
			expect(t.discord.redact(r.data.content)).toBe(
				"<:error:0> This command no longer exists. To see the commands, use </help:<id>>.",
			);
		});

		it("a renamed command's old slash name, while Discord still offers it, says its new name privately", async () => {
			const s = setup();
			const said = [];
			for (const [name, options] of [
				["msgs", [subcommand("setup")]],
				["msgs", [subcommand("pinbottom")]],
				["panel", []],
				["command", []],
				["wr", []],
				["speedrun", []],
			] as const) {
				const r = await run(s.general, s.owner, name, [...options]);
				expect(r.data.flags & EPHEMERAL).toBe(EPHEMERAL);
				said.push(t.discord.redact(r.data.content));
			}
			expect(said).toMatchInlineSnapshot(`
				[
				  "\`/msgs setup\` has a new home. The welcome and goodbye messages are set up in </welcome:<id>>.",
				  "\`/msgs pinbottom\` has a new home. Messages pinned at the bottom of a channel are set up in </pinbottom:<id>>.",
				  "\`/panel\` has a new home. Messages with role buttons are made in </rolebuttons:<id>>.",
				  "\`/command\` has a new home. Saved replies and quote lists are added and changed in </savedreplies:<id>>.",
				  "\`/wr\` has a new home. That's </speedrun wr:<id>> now.",
				  "\`/speedrun\` has a new home. That's </speedrun-setup:<id>> now.",
				]
			`);
		});

		it("a renamed command's old text name says its new name", async () => {
			const s = setup();
			const said = [];
			for (const typed of ["ip!messages", "ip!panel", "ip!command"]) {
				const start = t.discord.mark();
				t.discord.userSends(s.general, s.owner, typed);
				const reply = await t.discord.waitForBotMessage(s.general, {
					after: start,
				});
				said.push(t.discord.redact(reply.body.content));
			}
			expect(said).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, \`ip!messages\` has a new home. The welcome and goodbye messages are set up in </welcome:<id>>.",
				  "<@<user:owner>>, \`ip!panel\` has a new home. Messages with role buttons are made in </rolebuttons:<id>>.",
				  "<@<user:owner>>, \`ip!command\` has a new home. Saved replies and quote lists are added and changed in </savedreplies:<id>>.",
				]
			`);
		});

		it("/help with no argument: one private panel of the categories", async () => {
			const s = setup();
			const r = await run(s.general, s.member, "help");
			expect(r.type).toBe(4);
			expect(r.data.flags & EPHEMERAL).toBe(EPHEMERAL);
			expect(t.discord.redact(textOf(r.data))).toMatchSnapshot();
		});

		it("/help <command> shows that command's page in one panel", async () => {
			const s = setup();
			const ix = t.discord.slashCommand(s.general, s.member, "help", [
				stringOption("command", "autodelete"),
			]);
			const r = await t.discord.waitForInteractionResponse(ix);
			expect(r.type).toBe(4);
			expect(r.data.flags & EPHEMERAL).toBe(EPHEMERAL);
			// the page's short part: one answer, no followups
			await sleep(300);
			expect(t.discord.interactionResponses.get(ix.id)).toHaveLength(1);
			expect(t.discord.redact(textOf(r.data))).toMatchSnapshot();
		});

		it("/settings needs Manage Server: error is ephemeral", async () => {
			const s = setup();
			const r = await run(s.general, s.member, "settings");
			expect(r.data.flags).toBe(EPHEMERAL);
			expect(t.discord.redact(r.data.content)).toMatchInlineSnapshot(
				`"<:error:0> You need the **Manage Server** permission to use </settings:<id>>."`,
			);
		});

		/**
		 * /settings → General → Change, then the Prefix form, on the private panel (stored
		 * as a message, so its buttons can be pressed).
		 */
		async function savePrefix(s: ReturnType<typeof setup>, prefix: string) {
			t.discord.storeInteractionReplies = true;
			try {
				const ix = t.discord.slashCommand(
					s.general,
					s.owner,
					"settings",
				);
				await t.discord.waitForInteractionResponse(ix);
				const panel = t.discord.replyMessages.get(ix.id)!;
				const press = async (name: string) =>
					await t.discord.waitForInteractionResponse(
						t.discord.clickButton(
							panel,
							s.owner,
							idByLabelOrName(panel, name),
						),
					);
				await press("g"); // General's →
				const form = await press("Change");
				const saved = await t.discord.waitForInteractionResponse(
					t.discord.submitLabelledModal(
						s.general,
						s.owner,
						form.data.custom_id,
						{ prefix: { type: 4, value: prefix } },
						{ message: panel },
					),
				);
				expect(saved.type).toBe(7);
				return textOf(panel);
			} finally {
				t.discord.storeInteractionReplies = false;
			}
		}

		it("/settings sets the prefix once the guild has a settings row", async () => {
			const s = setup();
			// any text message makes the bot create the guild's row in `guilds`
			let start = t.discord.mark();
			t.discord.userSends(s.general, s.member, "ip!test");
			await t.discord.waitForBotMessage(s.general, { after: start });

			expect(await savePrefix(s, "!!")).toContain("**Prefix:** `!!`");
			start = t.discord.mark();
			t.discord.userSends(s.general, s.member, "!!test");
			await t.discord.waitForBotMessage(s.general, {
				after: start,
				match: /online and can reply/,
			});
		});

		it("/settings sets the prefix on a guild with no settings row yet: it creates the row", async () => {
			const s = setup();
			expect(await savePrefix(s, "!!")).toContain("**Prefix:** `!!`");
			const rows = await t.bot.query<{ prefix: string }>(
				"select prefix from guilds where id = ?",
				[s.guild.id],
			);
			expect(rows).toEqual([{ prefix: "!!" }]);
			const start = t.discord.mark();
			t.discord.userSends(s.general, s.member, "!!test");
			await t.discord.waitForBotMessage(s.general, {
				after: start,
				match: /online and can reply/,
			});
		});
	});

	// ---------------------------------------------------------------- guards (src/bot/framework/interactions/)

	describe("guards", () => {
		it("rejects interactions in DMs", async () => {
			const user = t.discord.createUser("dm-user");
			const ix = {
				id: String(BigInt(Date.now()) << 22n),
				token: "",
				type: 2,
				version: 1,
				application_id: t.discord.applicationId,
				channel_id: "1",
				user,
				locale: "en-US",
				data: { id: "1", name: "test", type: 1, options: [] },
			};
			ix.token = "itoken-" + ix.id;
			t.discord.interactionResponses.set(ix.id, []);
			t.discord.dispatch("INTERACTION_CREATE", {
				...ix,
				channel_id: undefined,
			});
			const r = await t.discord.waitForInteractionResponse(ix);
			expect(r).toEqual({
				kind: "callback",
				type: 4,
				data: {
					content:
						"This only works in a server. Use it in a server channel inter·punct is in.",
					flags: EPHEMERAL,
					allowed_mentions: { parse: [] },
				},
			});
		});

		it("answers commands in channels the bot can't see: an answer needs no permission there", async () => {
			const s = setup();
			const botRole = s.guild.botRole;
			const hidden = s.guild.addChannel("hidden", {
				overwrites: [
					{
						id: botRole.id,
						type: 0,
						allow: 0n,
						deny: Perm.ViewChannel | Perm.SendMessages,
					},
				],
			});
			const r = await run(hidden, s.member, "ping");
			expect(r.data.content).toBe("Pong!");
			const help = await run(hidden, s.member, "help");
			expect(help.data.flags & EPHEMERAL).toBe(EPHEMERAL);
		});

		it("unknown command names get an ephemeral error", async () => {
			const s = setup();
			const r = await run(
				s.general,
				s.member,
				"definitely-not-a-command",
			);
			expect(t.discord.redact(r)).toMatchInlineSnapshot(`
				{
				  "data": {
				    "allowed_mentions": {
				      "parse": [],
				      "roles": [],
				      "users": [],
				    },
				    "components": [],
				    "content": "<:error:0> This command no longer exists. To see the commands, use </help:<id>>.",
				    "flags": 64,
				  },
				  "kind": "callback",
				  "type": 4,
				}
			`);
		});

		it("context-menu commands without a handler", async () => {
			const s = setup();
			const ix = dispatchRaw(2, s.general, s.member, {
				data: {
					id: "1",
					name: "Some User Action",
					type: 2,
					target_id: s.member.id,
					resolved: { users: { [s.member.id]: s.member } },
				},
			});
			const r = await t.discord.waitForInteractionResponse(ix);
			expect(t.discord.redact(r.data.content)).toBe(
				"<:error:0> This command no longer exists. To see the commands, use </help:<id>>.",
			);
		});

		it("an unknown command in a channel the bot can't see says it no longer exists", async () => {
			const s = setup();
			const botRole = s.guild.botRole;
			const hidden = s.guild.addChannel("hidden", {
				overwrites: [
					{
						id: botRole.id,
						type: 0,
						allow: 0n,
						deny: Perm.ViewChannel,
					},
				],
			});
			const r = await run(hidden, s.member, "definitely-not-a-command");
			expect(t.discord.redact(r.data.content)).toBe(
				"<:error:0> This command no longer exists. To see the commands, use </help:<id>>.",
			);
		});

		it("a modal no handler knows answers that it expired", async () => {
			const s = setup();
			const ix = t.discord.submitModal(
				s.general,
				s.member,
				"NOSUCHMODAL|1",
				"text",
			);
			const r = await t.discord.waitForInteractionResponse(ix);
			expect(r).toEqual({
				kind: "callback",
				type: 4,
				data: {
					content:
						"<:error:0> This form is out of date. Open it again from its button or command.",
					flags: EPHEMERAL,
					allowed_mentions: { parse: [], users: [], roles: [] },
					components: [],
				},
			});
		});

		it("autocomplete for an unknown command gets no answer", async () => {
			const s = setup();
			const ix = t.discord.autocomplete(
				s.general,
				s.member,
				"definitely-not-a-command",
				[{ type: 3, name: "x", value: "a", focused: true }],
			);
			// a command after it is answered; the autocomplete still isn't
			await run(s.general, s.member, "definitely-not-a-command");
			expect(t.discord.interactionResponses.get(ix.id)).toEqual([]);
		});
	});

	// ---------------------------------------------------------------- /autodelete

	describe("/autodelete", () => {
		it("opens the rules panel, privately; members without Manage Server are refused", async () => {
			const s = setup();
			const r = await run(s.general, s.owner, "autodelete");
			expect(r.type).toBe(4);
			expect(r.data.flags & EPHEMERAL).toBe(EPHEMERAL);
			expect(textOf(r.data)).toContain("No rules yet.");
			const denied = await run(s.general, s.member, "autodelete");
			expect(denied.data.flags).toBe(EPHEMERAL);
			expect(t.discord.redact(denied.data.content)).toMatchInlineSnapshot(
				`"<:error:0> You need the **Manage Server** permission to use </autodelete:<id>>."`,
			);
		});

		it("the old subcommands (add, list, remove) are gone", async () => {
			const s = setup();
			for (const options of [
				[
					subcommandGroup("add", [
						subcommand("channel", [
							channelOption("channel", s.auto.id),
							stringOption("time", "1s"),
						]),
					]),
				],
				[subcommand("list")],
				[subcommand("remove", [stringOption("rule", "1")])],
			]) {
				const r = await run(s.general, s.owner, "autodelete", options);
				expect(t.discord.redact(r.data.content)).toBe(
					"<:error:0> This command no longer exists. To see the commands, use </help:<id>>.",
				);
			}
		});
	});

	describe("/remindme", () => {
		it("short reminders: ephemeral confirmation, then a DM after the duration", async () => {
			const s = setup();
			const start = t.discord.mark();
			const r = await run(s.general, s.member, "remindme", [
				stringOption("when", "1s"),
				stringOption("message", "drink water\nand stretch"),
			]);
			expect(
				stableTimes(textOf(t.discord.redact(r.data))),
			).toMatchInlineSnapshot(
				`"⏰ You'll get a DM <t:TIME:R>, on <t:TIME:f>."`,
			);
			expect(r.data.flags).toBe(EPHEMERAL | (1 << 15));

			const dm = t.discord.dmChannelFor(s.member);
			const sent = await t.discord.waitForBotMessage(dm, {
				after: start,
				timeout: 5000,
			});
			expect(stableTimes(textOf(t.discord.redact(sent.body))))
				.toMatchInlineSnapshot(`
				"## ⏰ Reminder
				> drink water
				> and stretch
				-# You set it <t:TIME:R> in <#<channel:general>>."
			`);
			// the slash form has no message to link: the button goes to the channel
			expect(JSON.stringify(sent.body.components)).toContain(
				'"label":"Go to the channel"',
			);
			expect(sent.body.allowed_mentions).toEqual({
				parse: [],
				users: [],
				roles: [],
			});
		});

		it("reminders under 60 s are kept in memory only (nothing in timed_events)", async () => {
			const s = setup();
			await run(s.general, s.member, "remindme", [
				stringOption("when", "50s"),
				stringOption("message", "later"),
			]);
			const rows = await t.bot.query(
				"select id from timed_events where key like ?",
				[`REMINDME:${s.member.id}:%`],
			);
			expect(rows).toEqual([]);
		});

		it("reminders 60 s or more out are stored in timed_events", async () => {
			const s = setup();
			const before = Date.now();
			await run(s.general, s.member, "remindme", [
				stringOption("when", "11 days"),
				stringOption("message", "far future"),
			]);
			const rows = await t.bot.query<any>(
				"select due_at, event, completed, status, key, created_at from timed_events where key like ?",
				[`REMINDME:${s.member.id}:%`],
			);
			expect(rows).toHaveLength(1);
			const row = rows[0];
			expect(row.status).toBe("NEW");
			expect(Boolean(row.completed)).toBe(false);
			expect(Number(row.due_at) - before).toBeGreaterThanOrEqual(
				11 * 86400000,
			);
			expect(Number(row.due_at) - before).toBeLessThan(
				11 * 86400000 + 60_000,
			);
			const ev = dbJson(row.event);
			expect(
				t.discord.redact({
					...ev,
					data: {
						...ev.data,
						set_at: "<now>",
					},
				}),
			).toMatchInlineSnapshot(`
				{
				  "data": {
				    "channel_id": "<channel:general>",
				    "link": "https://discord.com/channels/<guild:test guild>/<channel:general>",
				    "set_at": "<now>",
				    "text": "far future",
				    "user_id": "<user:member>",
				  },
				  "event": "send_pm",
				  "guild": "<guild:test guild>",
				  "kind": "feature",
				}
			`);
		});

		it("invalid duration", async () => {
			const s = setup();
			const r = await run(s.general, s.member, "remindme", [
				stringOption("when", "tomorrow"),
				stringOption("message", "x"),
			]);
			expect(r.data.content).toMatchInlineSnapshot(
				`
				"<:error:0> This needs a length of time, like 10s, 5m or 1h.
				Usage: \`/remindme when:<time> message:[message]\`
				[Help: remindme](<https://interpunct.info/help/fun/remindme>)"
			`,
			);
		});
	});

	// ---------------------------------------------------------------- /spoiler, /diagnose

	describe("/spoiler", () => {
		/** Serve `body` from a local "CDN" and run /spoiler with it attached. */
		async function spoilerWith(body: Buffer, filename: string) {
			const cdn = http.createServer((_req, res) => {
				res.writeHead(200, { "content-type": "image/png" });
				res.end(body);
			});
			await new Promise<void>((r) => cdn.listen(0, "127.0.0.1", r));
			try {
				const s = setup();
				const url = `http://127.0.0.1:${(cdn.address() as AddressInfo).port}/${filename}`;
				const ix = t.discord.slashCommand(
					s.general,
					s.member,
					"spoiler",
					[{ type: 11, name: "image", value: "777" }],
					{
						attachments: {
							"777": {
								id: "777",
								filename,
								size: body.length,
								url,
								proxy_url: url,
								content_type: "image/png",
							},
						},
					},
				);
				const first = await t.discord.waitForInteractionResponse(ix);
				const second = await t.discord.waitForInteractionResponse(ix, {
					nth: 1,
				});
				return { first, second };
			} finally {
				cdn.close();
			}
		}

		it("defers, downloads the attachment, and re-uploads it as SPOILER_<name>", async () => {
			const png = Buffer.from(
				"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
				"base64",
			);
			const { first, second } = await spoilerWith(png, "cat.png");
			// public: no flags
			expect(first).toEqual({ kind: "callback", type: 5, data: {} });
			expect(second.kind).toBe("edit_original");
			// sent as multipart/form-data (payload_json + files[0]) because of the file
			expect(second.data.content).toBe("Spoiler");
			expect(second.data.attachments).toEqual([
				{ id: 0, filename: "SPOILER_cat.png" },
			]);
			expect(
				second.data._files.map((f: any) => [f.field, f.filename]),
			).toEqual([["files[0]", "SPOILER_cat.png"]]);
		});

		it("a file the upload library can't sniff (truncated image) is still re-uploaded", async () => {
			// an 8-byte PNG header: the attachment's content type is passed on, so nothing is
			// sniffed
			const { second } = await spoilerWith(
				Buffer.from("89504e470d0a1a0a", "hex"),
				"broken.png",
			);
			expect(second.kind).toBe("edit_original");
			expect(second.data.content).toBe("Spoiler");
			expect(second.data.attachments).toEqual([
				{ id: 0, filename: "SPOILER_broken.png" },
			]);
			expect(
				second.data._files.map((f: any) => [f.field, f.filename]),
			).toEqual([["files[0]", "SPOILER_broken.png"]]);
		});

		it("missing attachment data", async () => {
			const s = setup();
			const r = await run(s.general, s.member, "spoiler", [
				{ type: 11, name: "image", value: "777" },
			]);
			expect(r.data.content).toMatchInlineSnapshot(
				`"<:error:0> No attachment given."`,
			);
		});
	});

	describe("/diagnose", () => {
		it("basic server info", async () => {
			const s = setup();
			const r = await run(s.general, s.member, "diagnose");
			// a components v2 layout, answered so everyone in the channel sees it
			expect(r.data.flags & (1 << 15)).toBeTruthy();
			expect(r.data.flags & (1 << 6)).toBeFalsy();
			expect(t.discord.redact(textOf(r.data))).toMatchInlineSnapshot(`
				"## Diagnostics
				Server ID: \`<guild:test guild>\` (shard id 0)

				### Support server
				If you need help with the bot, ask on [the support server](<https://interpunct.info/support>)."
			`);
		});

		it("mentions autodelete when rules exist", async () => {
			const guild = t.discord.createGuild();
			const general = guild.addChannel("general");
			const member = guild.addUser("member");
			// a prefix rule, as the autodelete panel stores it
			await t.bot.query(
				"insert into guilds (id, prefix, autodelete) values (?, 'ip!', ?)",
				[
					guild.id,
					JSON.stringify({
						rules: [
							storedDeleteRule(1, 300_000, {
								messages: { type: "prefix", prefixes: ["!!"] },
							}),
						],
						nextId: 2,
					}),
				],
			);
			t.discord.deliverGuild(guild);
			const r = await run(general, member, "diagnose");
			expect(t.discord.redact(textOf(r.data))).toMatchInlineSnapshot(`
				"## Diagnostics
				Server ID: \`<guild:test guild>\` (shard id 0)

				### Autodelete
				</autodelete:<id>> shows each rule and says which ones can't delete, and why.

				### Support server
				If you need help with the bot, ask on [the support server](<https://interpunct.info/support>)."
			`);
		});
	});
});
