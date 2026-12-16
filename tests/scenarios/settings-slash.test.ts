// /settings → General, which holds what /set did: the prefix, who sees errors and unknown
// commands, fun on or off; who may use it, and what each control stores (the same
// settings the text commands read; those are in settings.test.ts).

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import type { Step } from "../../sim/flow/format";
import {
	OPEN_GENERAL,
	playSettings,
	settingsColumn,
} from "../harness/features/settings";

const EPHEMERAL = 1 << 6;

const world = {
	roles: [{ name: "Mods" }],
	channels: [{ name: "general" }],
	users: [{ name: "owner", owner: true }, { name: "member" }],
};

/** /settings, then General's →, and it opened. */
const openGeneral: Step[] = [
	...OPEN_GENERAL,
	{ expect: { last: { contains: "## ⚙️ General", ephemeral: true } } },
];

describe("/settings → General", () => {
	const t = useBot();

	const play = (steps: Step[]) => playSettings(t.discord, world, steps);
	const column = (guildId: string, name: string) =>
		settingsColumn(t.bot, guildId, name);

	it("/set is gone: only /settings is registered, with no options", async () => {
		await t.bot.waitForEvent({ event: "slashCommandsSynced" });
		const posted = t.discord.calls.filter(
			(c) => c.route === "POST /applications/:app/commands",
		);
		expect(posted.map((c) => c.body.name)).not.toContain("set");
		expect(
			posted.find((c) => c.body.name === "settings")?.body.options ?? [],
		).toEqual([]);
	});

	it("fun: Turn off, then Turn on", async () => {
		const s = await play([
			...openGeneral,
			{ click: "Turn off" },
			{
				expect: {
					last: { contains: "**Fun commands and games:** off" },
				},
			},
		]);
		// SQLite returns 0 or 1
		expect(Boolean(await column(s.guild.id, "fun_enabled"))).toBe(false);
		await s.run({ click: "Turn on" });
		expect(Boolean(await column(s.guild.id, "fun_enabled"))).toBe(true);
	}, 60_000);

	it("who sees errors and unknown commands: each choice is stored", async () => {
		const s = await play(openGeneral);
		const stored: unknown[] = [];
		for (const v of ["never", "admins", "always"]) {
			const r = await s.run({ select: [v], placeholder: "Errors" });
			expect(r.error).toBeUndefined();
			stored.push(await column(s.guild.id, "command_errors"));
		}
		for (const v of ["never", "admins", "always"]) {
			const r = await s.run({
				select: [v],
				placeholder: "Unknown commands",
			});
			expect(r.error).toBeUndefined();
			stored.push(await column(s.guild.id, "unknown_commands"));
		}
		expect(stored).toEqual([
			"never",
			"admins",
			"always",
			"never",
			"admins",
			"always",
		]);
	}, 60_000);

	it("the prefix: Change opens a form; the new prefix is trimmed and stored", async () => {
		const s = await play([
			...openGeneral,
			{ click: "Change" },
			{ submit: { "Prefix for text commands": "  hey bot  " } },
			{ expect: { last: { contains: "**Prefix:** `hey bot`" } } },
		]);
		expect(await column(s.guild.id, "prefix")).toBe("hey bot");
	}, 60_000);

	it("a word prefix's example has a space before the command", async () => {
		await play([
			...openGeneral,
			{ click: "Change" },
			{ submit: { "Prefix for text commands": "pls" } },
			{ expect: { last: { contains: "like `pls help`" } } },
		]);
	}, 60_000);

	it("the prefix: spaces only is refused, privately, and the prefix stays", async () => {
		const s = await play([
			...openGeneral,
			{ click: "Change" },
			{ submit: { "Prefix for text commands": "   " } },
			{
				expect: {
					last: {
						contains: "The prefix can't be empty.",
						ephemeral: true,
					},
				},
			},
		]);
		expect(await column(s.guild.id, "prefix")).toBe("ip!");
	}, 60_000);

	it("a member without Manage Server is refused, privately", async () => {
		await play([
			{ as: "member", in: "general", slash: "settings" },
			{
				expect: {
					last: {
						contains:
							"You need the **Manage Server** permission to use /settings.",
						ephemeral: true,
					},
				},
			},
		]);
	}, 60_000);

	it("the old bot manager role doesn't count, and the refusal says why", async () => {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const managers = guild.addRole("bot managers");
		const manager = t.discord.createUser("manager");
		guild.addMember(manager, [managers]);
		await t.bot.query(
			"insert into guilds (id, prefix, manage_bot_role) values (?, ?, ?)",
			[guild.id, "ip!", managers.id],
		);
		t.discord.deliverGuild(guild);
		const ix = t.discord.slashCommand(general, manager, "settings", []);
		const r = await t.discord.waitForInteractionResponse(ix);
		expect(r.data?.flags).toBe(EPHEMERAL);
		expect(t.discord.redact(r.data?.content)).toMatchInlineSnapshot(
			`"<:error:0> You need the **Manage Server** permission to use </settings:<id>>. The @bot managers role doesn't count anymore, because I no longer have a bot manager role. A server admin can give Manage Server to a role in Server Settings → Roles."`,
		);
	});
});
