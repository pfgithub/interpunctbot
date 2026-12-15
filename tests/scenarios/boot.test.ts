import { describe, expect, it, vi } from "vitest";
import { GatewayIntentBits } from "discord-api-types/v10";
import { useBot } from "../harness/bot";

describe("boot", () => {
	const t = useBot();

	it("identifies with the expected intents", () => {
		// The intents decide how much gateway traffic the bot receives (and
		// GuildMembers / MessageContent are privileged). Changing them should be
		// a deliberate decision, so they're pinned here.
		const intents: number = t.discord.lastIdentify!.intents;
		// one name per bit: newer discord-api-types keep deprecated aliases
		// (GuildBans = GuildModeration) after the current name, plus None = 0
		const seen = new Set<number>();
		const names = Object.entries(
			GatewayIntentBits as Record<string, string | number>,
		)
			.filter(
				([k, v]) =>
					typeof v === "number" &&
					v !== 0 &&
					isNaN(Number(k)) &&
					(intents & v) === v,
			)
			.filter(
				([, v]) => !seen.has(v as number) && !!seen.add(v as number),
			)
			.map(([k]) => k)
			.sort();
		expect(names).toMatchInlineSnapshot(`
			[
			  "DirectMessageReactions",
			  "DirectMessages",
			  "GuildExpressions",
			  "GuildMembers",
			  "GuildMessageReactions",
			  "GuildMessages",
			  "GuildModeration",
			  "Guilds",
			  "MessageContent",
			]
		`);
	});

	it("sets its presence", async () => {
		await vi.waitFor(() => expect(t.discord.presence).not.toBeNull());
		expect(t.discord.presence).toMatchObject({
			activities: [
				{
					name: expect.stringMatching(/^ip!help on \d+ servers$/),
					type: 3,
				},
			],
			status: "idle", // non-production
		});
	});

	it("registers its global slash commands", async () => {
		await t.bot.waitForEvent({ event: "slashCommandsSynced" });
		// each name once: a test that restarts the bot has it post some again
		const posted = [
			...new Set(
				t.discord.calls
					.filter(
						(c) => c.route === "POST /applications/:app/commands",
					)
					.map((c) => c.body.name as string),
			),
		].sort();
		expect(posted.length).toBeGreaterThan(0);
		expect(posted).toMatchSnapshot();
	});

	it("registers slash descriptions as plain text (no docs markup)", async () => {
		await t.bot.waitForEvent({ event: "slashCommandsSynced" });
		const descriptions: string[] = [];
		const walk = (
			path: string,
			node: { name: string; description?: string; options?: unknown[] },
		) => {
			const here = path ? path + " " + node.name : "/" + node.name;
			if (node.description)
				descriptions.push(here + ": " + node.description);
			for (const o of (node.options ?? []) as (typeof node)[])
				walk(here, o);
		};
		// each command's last body: a test that restarts the bot has it post some again
		const posted = new Map<string, Parameters<typeof walk>[1]>();
		for (const call of t.discord.calls.filter(
			(c) => c.route === "POST /applications/:app/commands",
		))
			posted.set(call.body.name, call.body);
		for (const body of posted.values()) walk("", body);
		expect(descriptions.filter((d) => d.includes("{"))).toEqual([]);
		expect(descriptions.sort()).toMatchSnapshot();
	});
	it("after a restart, re-posts only the commands whose options differ from Discord's copy", async () => {
		await t.bot.waitForEvent({ event: "slashCommandsSynced" });
		const byName = (name: string) =>
			[...t.discord.registeredCommands.values()].find(
				(c) => c.name === name,
			);
		const before = t.discord.mark();
		await t.bot.restart(async () => {
			// differences the comparison ignores: padding whitespace, `false`, empty arrays
			const ping = byName("ping");
			ping.options = [...(ping.options ?? [])];
			const autopublish = byName("autopublish");
			autopublish.options = structuredClone(autopublish.options);
			autopublish.options[0].description =
				"  " + autopublish.options[0].description + " ";
			autopublish.options[0].required = false;
			autopublish.options[0].choices = [];
			// a difference that counts: an option's description changed
			const slowmode = byName("slowmode");
			slowmode.options = structuredClone(slowmode.options);
			slowmode.options[0].description += " (old)";
		});
		const reposted = t.discord.calls
			.slice(before)
			.filter((c) => c.route === "POST /applications/:app/commands")
			.map((c) => c.body.name);
		expect(reposted).toEqual(["slowmode"]);
	});
});
