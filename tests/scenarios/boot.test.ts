import { describe, expect, it, vi } from "vitest";
import { GatewayIntentBits } from "discord-api-types/v10";
import { useBot } from "../harness/bot";

describe("boot", () => {
	const t = useBot();

	it("identifies with the expected intents", () => {
		// The intents decide how much gateway traffic the bot receives (and
		// GuildMembers / MessageContent are privileged). Changing them should be
		// a deliberate decision, so they're pinned here.
		const intents: number = t.discord.lastIdentify.intents;
		// one name per bit: newer discord-api-types keep deprecated aliases
		// (GuildBans = GuildModeration) after the current name, plus None = 0
		const seen = new Set<number>();
		const names = Object.entries(GatewayIntentBits)
			.filter(([k, v]) => typeof v === "number" && v !== 0 && isNaN(Number(k)) && (intents & v) === v)
			.filter(([, v]) => !seen.has(v as number) && !!seen.add(v as number))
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
			activities: [{ name: expect.stringMatching(/^ip!help on \d+ servers$/), type: 3 }],
			status: "idle", // non-production
		});
	});

	it("registers its global slash commands", async () => {
		await t.bot.waitForOutput(/Slash commands up to date!/);
		const posted = t.discord.calls
			.filter(c => c.route === "POST /applications/:app/commands")
			.map(c => c.body.name)
			.sort();
		expect(posted.length).toBeGreaterThan(0);
		expect(posted).toMatchSnapshot();
	});
});
