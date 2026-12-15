import http from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { useBot, dbJson } from "../harness/bot";
import { Perm, type FakeChannel, type FakeUser } from "../harness/fake-discord";
import { rowsOf, textOf } from "../harness/layout";

const EPHEMERAL = 1 << 6;

// option-tree helpers
const sub = (name: string, options: unknown[] = []) => ({
	type: 1,
	name,
	options,
});
const group = (name: string, options: unknown[]) => ({
	type: 2,
	name,
	options,
});
const str = (name: string, value: string) => ({ type: 3, name, value });
const chan = (name: string, value: string) => ({ type: 7, name, value });

/** `<t:1234567890>` style timestamps aren't snowflakes; make them stable too. */
const stableTimes = (s: string) =>
	s.replace(/<t:\d+(:\w)?>/g, (_m, f) => `<t:TIME${f ?? ""}>`);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("slash commands", () => {
	const t = useBot();

	/** Fresh guild: owner (admin), a plain member, #general, #auto. */
	function setup(opts: { botPermissions?: bigint } = {}) {
		const guild = t.discord.createGuild({
			botPermissions: opts.botPermissions,
		});
		const general = guild.addChannel("general");
		const auto = guild.addChannel("auto");
		const member = t.discord.makeUser("member");
		guild.addMember(member);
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
		it("/test replies publicly through the interaction", async () => {
			const s = setup();
			const r = await run(s.general, s.member, "test");
			expect(t.discord.redact(r)).toMatchInlineSnapshot(`
				{
				  "data": {
				    "allowed_mentions": {
				      "parse": [],
				      "roles": [],
				      "users": [],
				    },
				    "components": [],
				    "content": "<:success:0> it works! This is the default webpage for this web server.",
				  },
				  "kind": "callback",
				  "type": 4,
				}
			`);
		});

		it("/ping replies Pong! (or misses, 10% of the time)", async () => {
			const s = setup();
			const r = await run(s.general, s.member, "ping");
			expect(r.kind).toBe("callback");
			expect(r.type).toBe(4);
			expect(["Pong!", "\\*misses\\*"]).toContain(r.data.content);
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
				str("command", "autodelete"),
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
		async function setPrefix(s: ReturnType<typeof setup>, prefix: string) {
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
							rowsOf(panel as any)
								.flatMap((r) => r.components)
								.find(
									(c) =>
										c.label === name ||
										c.custom_id?.endsWith("|" + name),
								).custom_id,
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

			expect(await setPrefix(s, "!!")).toContain("**Prefix:** `!!`");
			start = t.discord.mark();
			t.discord.userSends(s.general, s.member, "!!test");
			await t.discord.waitForBotMessage(s.general, {
				after: start,
				match: /it works!/,
			});
		});

		it("/settings sets the prefix on a guild with no settings row yet: it creates the row", async () => {
			const s = setup();
			expect(await setPrefix(s, "!!")).toContain("**Prefix:** `!!`");
			const rows = await t.bot.query<{ prefix: string }>(
				"select prefix from guilds where id = ?",
				[s.guild.id],
			);
			expect(rows).toEqual([{ prefix: "!!" }]);
			const start = t.discord.mark();
			t.discord.userSends(s.general, s.member, "!!test");
			await t.discord.waitForBotMessage(s.general, {
				after: start,
				match: /it works!/,
			});
		});
	});

	// ---------------------------------------------------------------- guards (src/bot/framework/interactions.ts)

	describe("guards", () => {
		it("rejects interactions in DMs", async () => {
			const user = t.discord.makeUser("dm-user");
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
						"This only works in a server. Use it in a server channel where I am.",
					flags: EPHEMERAL,
					allowed_mentions: { parse: [] },
				},
			});
		});

		it("refuses commands in channels the bot can't see", async () => {
			const s = setup();
			const botRole = s.guild.roles.find(
				(r) => r.name === "inter·punct",
			)!;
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
			const r = await run(hidden, s.member, "test");
			expect(r.data).toEqual({
				content:
					"I can't see this channel, so I can't answer here. Give my role the **View Channel** permission in this channel's permissions, then try again.",
				flags: EPHEMERAL,
				allowed_mentions: { parse: [], users: [], roles: [] },
				components: [],
			});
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

		it("an unknown command in a channel the bot can't see gets the visibility refusal", async () => {
			const s = setup();
			const botRole = s.guild.roles.find(
				(r) => r.name === "inter·punct",
			)!;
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
			expect(r).toEqual({
				kind: "callback",
				type: 4,
				data: {
					content:
						"I can't see this channel, so I can't answer here. Give my role the **View Channel** permission in this channel's permissions, then try again.",
					flags: EPHEMERAL,
					allowed_mentions: { parse: [], users: [], roles: [] },
					components: [],
				},
			});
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
					group("add", [
						sub("channel", [
							chan("channel", s.auto.id),
							str("time", "1s"),
						]),
					]),
				],
				[sub("list")],
				[sub("remove", [str("rule", "1")])],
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
				str("when", "1s"),
				str("message", "drink water\nand stretch"),
			]);
			expect(
				stableTimes(t.discord.redact(r.data.content)),
			).toMatchInlineSnapshot(`"Reminder set for <t:TIME> (<t:TIME:R>)"`);
			expect(r.data.flags).toBe(EPHEMERAL);

			const dm = t.discord.dmChannelFor(s.member);
			const sent = await t.discord.waitForBotMessage(dm, {
				after: start,
				timeout: 5000,
			});
			expect(stableTimes(t.discord.redact(sent.body.content)))
				.toMatchInlineSnapshot(`
				"Reminder in <#<channel:general>> from <t:TIME>:
				> drink water
				> and stretch"
			`);
			expect(sent.body.allowed_mentions).toEqual({
				parse: [],
				users: [],
				roles: [],
			});
		});

		it("reminders under 60 s are kept in memory only (nothing in timed_events)", async () => {
			const s = setup();
			await run(s.general, s.member, "remindme", [
				str("when", "50s"),
				str("message", "later"),
			]);
			const rows = await t.bot.query(
				"select id from timed_events where search = ?",
				["REMINDME:" + s.member.id],
			);
			expect(rows).toEqual([]);
		});

		it("reminders 60 s or more out are stored in timed_events", async () => {
			const s = setup();
			const before = Date.now();
			await run(s.general, s.member, "remindme", [
				str("when", "11 days"),
				str("message", "far future"),
			]);
			const rows = await t.bot.query<any>(
				"select time, event, completed, status, search, created_time from timed_events where search = ?",
				["REMINDME:" + s.member.id],
			);
			expect(rows).toHaveLength(1);
			const row = rows[0];
			expect(row.status).toBe("NEW");
			expect(Boolean(row.completed)).toBe(false);
			expect(Number(row.time) - before).toBeGreaterThanOrEqual(
				11 * 86400000,
			);
			expect(Number(row.time) - before).toBeLessThan(
				11 * 86400000 + 60_000,
			);
			const ev = dbJson(row.event);
			expect(
				t.discord.redact({
					...ev,
					data: { ...ev.data, message: stableTimes(ev.data.message) },
				}),
			).toMatchInlineSnapshot(`
				{
				  "data": {
				    "message": "Reminder in <#<channel:general>> from <t:TIME>:
				> far future",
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
				str("when", "tomorrow"),
				str("message", "x"),
			]);
			expect(r.data.content).toMatchInlineSnapshot(
				`
				"<:error:0> I need a length of time here, like 10s, 5m or 1h.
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
			expect(t.discord.redact(r)).toMatchInlineSnapshot(`
				{
				  "data": {
				    "allowed_mentions": {
				      "parse": [],
				      "roles": [],
				      "users": [],
				    },
				    "components": [],
				    "content": "Diagnostics:
				Server ID: \`<guild:test guild>\` (shard id 0)

				Support server:
				If you need help with the bot, you can ask on the support server: <https://interpunct.info/support>",
				  },
				  "kind": "callback",
				  "type": 4,
				}
			`);
		});

		it("mentions autodelete when rules exist", async () => {
			const guild = t.discord.createGuild();
			const general = guild.addChannel("general");
			const member = t.discord.makeUser("member");
			guild.addMember(member);
			// a prefix rule, as the autodelete panel stores it
			await t.bot.query(
				"insert into guilds (id, prefix, autodelete) values (?, 'ip!', ?)",
				[
					guild.id,
					JSON.stringify({
						rules: [
							{
								type: "prefix",
								prefix: "!!",
								duration: 300_000,
								id: 1,
							},
						],
						nextID: 2,
					}),
				],
			);
			t.discord.deliverGuild(guild);
			const r = await run(general, member, "diagnose");
			expect(t.discord.redact(r.data.content)).toMatchInlineSnapshot(`
				"Diagnostics:
				Server ID: \`<guild:test guild>\` (shard id 0)

				Autodelete:
				Diagnostics for autodelete are not implemented yet. If you are having trouble with autodelete, you can ask for help on the support server

				Support server:
				If you need help with the bot, you can ask on the support server: <https://interpunct.info/support>"
			`);
		});
	});
});
