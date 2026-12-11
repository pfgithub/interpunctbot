import http from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { useBot, dbJson } from "../harness/bot";
import {
	ALL_PERMISSIONS,
	Perm,
	type FakeChannel,
	type FakeMessage,
	type FakeUser,
} from "../harness/fake-discord";

const DELETE_ROUTE = "DELETE /channels/:channel_id/messages/:message_id";
const CROSSPOST_ROUTE =
	"POST /channels/:channel_id/messages/:message_id/crosspost";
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

describe("slash commands", () => {
	const t = useBot();

	/** Fresh guild: owner (admin), a plain member, #general, #auto. */
	function setup(opts: { botPermissions?: bigint } = {}) {
		const guild = t.discord.createGuild({
			botPermissions: opts.botPermissions,
		});
		const general = guild.addChannel("general");
		const auto = guild.addChannel("auto");
		const news = guild.addChannel("news", { type: 5 });
		const member = t.discord.makeUser("member");
		guild.addMember(member);
		t.discord.deliverGuild(guild);
		return { guild, general, auto, news, member, owner: guild.owner };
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

	async function errorsFor(
		guildId: string,
	): Promise<{ source: string; message: string }[]> {
		return await t.bot.query<{ source: string; message: string }>(
			"select source, message from error_reports where guild = ? order by id",
			[guildId],
		);
	}

	async function expectNotDeleted(msg: FakeMessage, waitMs: number) {
		await new Promise((r) => setTimeout(r, waitMs));
		expect(
			t.discord.calls.filter(
				(c) =>
					c.route === DELETE_ROUTE && c.params.message_id === msg.id,
			),
		).toEqual([]);
	}

	// ---------------------------------------------------------------- old-router commands via slash

	describe("commands routed to the text-command handlers", () => {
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
				    "content": "<:success:<id>> it works! This is the default webpage for this web server.",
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

		it("/help with no argument", async () => {
			const s = setup();
			const r = await run(s.general, s.member, "help");
			expect(r.type).toBe(4);
			expect(t.discord.redact(r.data.content)).toMatchSnapshot();
		});

		it("/help <command> shows that command's help", async () => {
			const s = setup();
			const r = await run(s.general, s.member, "help", [
				str("command", "autodelete"),
			]);
			expect(r.type).toBe(4);
			expect(t.discord.redact(r.data.content)).toMatchSnapshot();
		});

		it("/set prefix needs Manage Server: error is ephemeral", async () => {
			const s = setup();
			const r = await run(s.general, s.member, "set", [
				sub("prefix", [str("to", "!!")]),
			]);
			expect(r.data.flags).toBe(EPHEMERAL);
			expect(t.discord.redact(r.data.content)).toMatchInlineSnapshot(
				`"<:error:<id>> You need permisison to \`Manage Server\` to use this command"`,
			);
		});

		it("/set prefix works for admins once the guild has a settings row", async () => {
			const s = setup();
			// any text message makes the bot create the guild's row in `guilds`
			let start = t.discord.mark();
			t.discord.userSends(s.general, s.member, "ip!test");
			await t.discord.waitForBotMessage(s.general, { after: start });

			const r = await run(s.general, s.owner, "set", [
				sub("prefix", [str("to", "!!")]),
			]);
			expect(t.discord.redact(r)).toMatchInlineSnapshot(`
				{
				  "data": {
				    "allowed_mentions": {
				      "parse": [],
				      "roles": [],
				      "users": [],
				    },
				    "components": [],
				    "content": "<:success:<id>> Prefix changed to !!.
				> Try it out with \`!!test\`.",
				  },
				  "kind": "callback",
				  "type": 4,
				}
			`);
			start = t.discord.mark();
			t.discord.userSends(s.general, s.member, "!!test");
			await t.discord.waitForBotMessage(s.general, {
				after: start,
				match: /it works!/,
			});
		});

		it("/set prefix on a guild with no settings row yet creates the row", async () => {
			// Database._set() used to be a bare UPDATE, which hit 0 rows here (the
			// interaction path never read the prefix first, which is what inserts the row).
			const s = setup();
			const r = await run(s.general, s.owner, "set", [
				sub("prefix", [str("to", "!!")]),
			]);
			expect(r.data.content).toMatch(/Prefix changed to !!/);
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

	// ---------------------------------------------------------------- guards in do_handle_interaction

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
					content: "× DMs not supported.",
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
					"Commands cannot be used in this channel because I don't have permission to see it.",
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
				    },
				    "content": "<:error:<id>> Unsupported interaction / This command should not exist.",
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
			expect(r.data.content).toBe(
				"× Unsupported interaction / This command should not exist",
			);
		});
	});

	// ---------------------------------------------------------------- libfancy: /autodelete

	describe("/autodelete", () => {
		it("add channel: public confirmation, then deletes messages in the channel", async () => {
			const s = setup();
			const r = await run(s.general, s.owner, "autodelete", [
				group("add", [
					sub("channel", [
						chan("channel", s.auto.id),
						str("time", "1s"),
					]),
				]),
			]);
			expect(t.discord.redact(r)).toMatchInlineSnapshot(`
				{
				  "data": {
				    "allowed_mentions": {
				      "parse": [],
				      "roles": [],
				      "users": [],
				    },
				    "components": [],
				    "content": "These types of messages will be automatically deleted after 1 second.
				> To remove this rule, \`ip!autodelete remove 1\`",
				  },
				  "kind": "callback",
				  "type": 4,
				}
			`);
			const msg = t.discord.userSends(s.auto, s.member, "bye soon");
			await t.discord.waitForCall(
				(c) =>
					c.route === DELETE_ROUTE && c.params.message_id === msg.id,
				{ timeout: 5000 },
			);
			expect(msg.deleted).toBe(true);
		});

		it("add channel: refuses members without Manage Server", async () => {
			const s = setup();
			const r = await run(s.general, s.member, "autodelete", [
				group("add", [
					sub("channel", [
						chan("channel", s.auto.id),
						str("time", "1s"),
					]),
				]),
			]);
			expect(t.discord.redact(r)).toMatchInlineSnapshot(`
				{
				  "data": {
				    "allowed_mentions": {
				      "parse": [],
				      "roles": [],
				      "users": [],
				    },
				    "components": [],
				    "content": "× Error: You need permisison to \`Manage Server\` to use this command",
				    "flags": 64,
				  },
				  "kind": "callback",
				  "type": 4,
				}
			`);
		});

		it("add channel: refuses when the bot lacks Manage Messages", async () => {
			const s = setup({
				botPermissions:
					ALL_PERMISSIONS &
					~Perm.Administrator &
					~Perm.ManageMessages,
			});
			const r = await run(s.general, s.owner, "autodelete", [
				group("add", [
					sub("channel", [
						chan("channel", s.auto.id),
						str("time", "1s"),
					]),
				]),
			]);
			expect(t.discord.redact(r.data.content)).toMatchInlineSnapshot(
				`"× Error: <@<user:bot>> needs permission to \`Manage Messages\` in <#<channel:auto>> to use this command."`,
			);
		});

		it("add channel: invalid duration", async () => {
			const s = setup();
			const r = await run(s.general, s.owner, "autodelete", [
				group("add", [
					sub("channel", [
						chan("channel", s.auto.id),
						str("time", "soon"),
					]),
				]),
			]);
			expect(r.data.content).toMatchInlineSnapshot(
				`"× Error: error in argument [missing number]: missing number"`,
			);
			expect(r.data.flags).toBe(EPHEMERAL);
		});

		it("add prefix + list + remove", async () => {
			const s = setup();
			await run(s.general, s.owner, "autodelete", [
				group("add", [
					sub("prefix", [str("prefix", "!!"), str("time", "5m")]),
				]),
			]);
			await run(s.general, s.owner, "autodelete", [
				group("add", [
					sub("channel", [
						chan("channel", s.auto.id),
						str("time", "1s"),
					]),
				]),
			]);
			const list = await run(s.general, s.owner, "autodelete", [
				sub("list"),
			]);
			expect(t.discord.redact(list.data.content)).toMatchInlineSnapshot(`
				"Autodelete Rules:
				(Remove with /autodelete remove)
				1 - Remove messages starting with !! after 5 minutes
				2 - Remove messages in <#<channel:auto>> after 1 second"
			`);

			const removed = await run(s.general, s.owner, "autodelete", [
				sub("remove", [str("rule", "2")]),
			]);
			expect(removed.data.content).toBe("✓ Removed rule");
			const missing = await run(s.general, s.owner, "autodelete", [
				sub("remove", [str("rule", "2")]),
			]);
			expect(missing.data.content).toMatchInlineSnapshot(
				`"× Error: Could not find rule 2?"`,
			);

			const msg = t.discord.userSends(s.auto, s.member, "stays now");
			await expectNotDeleted(msg, 1800);
		});

		it("libfancy replies don't ping @everyone when echoing user text", async () => {
			// fancylib mtmentions() used to allow @everyone on every message.
			const s = setup();
			await run(s.general, s.owner, "autodelete", [
				group("add", [
					sub("prefix", [
						str("prefix", "@everyone"),
						str("time", "5m"),
					]),
				]),
			]);
			const list = await run(s.general, s.owner, "autodelete", [
				sub("list"),
			]);
			expect(list.data.content).toContain("@everyone");
			expect(list.data.allowed_mentions).toEqual({
				parse: [],
				users: [],
				roles: [],
			});
		});

		it("remove: autocomplete lists rules", async () => {
			const s = setup();
			await run(s.general, s.owner, "autodelete", [
				group("add", [
					sub("channel", [
						chan("channel", s.auto.id),
						str("time", "1s"),
					]),
				]),
			]);
			const ac = dispatchRaw(4, s.general, s.owner, {
				data: {
					id: "1",
					name: "autodelete",
					type: 1,
					options: [
						sub("remove", [
							{ type: 3, name: "rule", value: "", focused: true },
						]),
					],
				},
			});
			const r = await t.discord.waitForInteractionResponse(ac);
			expect(t.discord.redact(r)).toMatchInlineSnapshot(`
				{
				  "data": {
				    "choices": [
				      {
				        "name": "1 - #auto after 1 second",
				        "value": "1 - #auto after 1 second",
				      },
				    ],
				  },
				  "kind": "callback",
				  "type": 8,
				}
			`);
		});
	});

	// ---------------------------------------------------------------- libfancy: /autopublish

	describe("/autopublish (libfancy)", () => {
		it("add: only accepts announcement channels", async () => {
			const s = setup();
			const r = await run(s.general, s.owner, "autopublish", [
				sub("add", [chan("channel", s.general.id)]),
			]);
			expect(r.data.content).toMatchInlineSnapshot(
				`"× Error: The selected channel is not an announcements channel"`,
			);
		});

		it("add: confirms, then crossposts every new message in the channel", async () => {
			const s = setup();
			const r = await run(s.general, s.owner, "autopublish", [
				sub("add", [chan("channel", s.news.id)]),
			]);
			expect(t.discord.redact(r)).toMatchInlineSnapshot(`
				{
				  "data": {
				    "allowed_mentions": {
				      "parse": [],
				      "roles": [],
				      "users": [],
				    },
				    "components": [],
				    "content": "These types of messages will be automatically published .
				> To remove this rule, \`ip!autodelete remove 1\`",
				    "flags": 0,
				  },
				  "kind": "callback",
				  "type": 4,
				}
			`);
			const msg = t.discord.userSends(s.news, s.member, "big news");
			const cp = await t.discord.waitForCall(
				(c) =>
					c.route === CROSSPOST_ROUTE &&
					c.params.message_id === msg.id,
			);
			expect(cp.status).toBe(200);
			expect(msg.flags & 1).toBe(1);
		});

		it("a message that's already published is not reported as an error", async () => {
			// "This message has already been crossposted." (40033) used to be reported as an error.
			const s = setup();
			await run(s.general, s.owner, "autopublish", [
				sub("add", [chan("channel", s.news.id)]),
			]);
			const msg = t.discord.userSends(s.news, s.member, "already out", {
				flags: 1,
			});
			const cp = await t.discord.waitForCall(
				(c) =>
					c.route === CROSSPOST_ROUTE &&
					c.params.message_id === msg.id,
			);
			expect(cp.status).toBe(400);
			await new Promise((r) => setTimeout(r, 200));
			expect(await errorsFor(s.guild.id)).toEqual([]);
		});

		it("is listed by /autodelete list", async () => {
			const s = setup();
			await run(s.general, s.owner, "autopublish", [
				sub("add", [chan("channel", s.news.id)]),
			]);
			const list = await run(s.general, s.owner, "autodelete", [
				sub("list"),
			]);
			expect(t.discord.redact(list.data.content)).toMatchInlineSnapshot(`
				"Autodelete Rules:
				(Remove with /autodelete remove)
				1 - Automatically publish messages in #<channel:news>"
			`);
		});
	});

	// ---------------------------------------------------------------- libfancy: /remindme

	describe("/remindme (libfancy)", () => {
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

		it("reminders under 60 s are kept in memory only (nothing in timed_events_at2)", async () => {
			const s = setup();
			await run(s.general, s.member, "remindme", [
				str("when", "50s"),
				str("message", "later"),
			]);
			const rows = await t.bot.query(
				"select id from timed_events_at2 where search = ?",
				["REMINDME:" + s.member.id],
			);
			expect(rows).toEqual([]);
		});

		it("reminders 60 s or more out are stored in timed_events_at2", async () => {
			const s = setup();
			const before = Date.now();
			await run(s.general, s.member, "remindme", [
				str("when", "11 days"),
				str("message", "far future"),
			]);
			const rows = await t.bot.query<any>(
				"select time, event, completed, status, search, created_time from timed_events_at2 where search = ?",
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
				`"× Error: error in argument [missing number]: missing number"`,
			);
		});
	});

	// ---------------------------------------------------------------- libfancy: /spoiler, /diagnose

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
			// public: no flags (libfancy sent "flags": 0, which Discord reads the same)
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
			// was KNOWN BUG: @discordjs/rest 1 threw while sniffing an 8-byte PNG header and
			// fancylib replied with a generic error. Fixed by the @discordjs/rest 2 upgrade;
			// fancylib also passes the attachment's content type, so nothing is sniffed.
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
				`"× Error: error in argument [no attachment given]: no attachment given"`,
			);
		});
	});

	describe("/diagnose (libfancy)", () => {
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
				If you need help with the bot, you can ask on the support server: <https://discord.gg/HVWCeXc>",
				  },
				  "kind": "callback",
				  "type": 4,
				}
			`);
		});

		it("mentions autodelete when rules exist", async () => {
			const s = setup();
			await run(s.general, s.owner, "autodelete", [
				group("add", [
					sub("prefix", [str("prefix", "!!"), str("time", "5m")]),
				]),
			]);
			const r = await run(s.general, s.member, "diagnose");
			expect(t.discord.redact(r.data.content)).toMatchInlineSnapshot(`
				"Diagnostics:
				Server ID: \`<guild:test guild>\` (shard id 0)

				Autodelete:
				Diagnostics for autodelete are not implemented yet. If you are having trouble with autodelete, you can ask for help on the support server

				Support server:
				If you need help with the bot, you can ask on the support server: <https://discord.gg/HVWCeXc>"
			`);
		});
	});
});
