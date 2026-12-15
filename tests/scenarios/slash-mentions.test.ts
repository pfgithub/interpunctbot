// Slash command mentions (src/bot/slash-mentions.ts): every bot process reads the
// registered commands' ids at startup, so a reply can mention a command as
// `</name sub:id>` with this application's id. Shown through the UX samples
// (demo/features/ux-samples), the only replies that use mentions so far.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import type { FakeDiscord } from "../harness/fake-discord";

const sub = (name: string, options: unknown[] = []) => ({
	type: 1,
	name,
	options,
});

function idOf(discord: FakeDiscord, name: string): string {
	const cmd = [...discord.registeredCommands.values()].find(
		(c: { name: string }) => c.name === name,
	) as { id: string } | undefined;
	if (!cmd) throw new Error(`no registered command ${name}`);
	return cmd.id;
}

/** `/set prefix to:!` as the owner: the reply mentions /help. */
async function setPrefixReply(t: ReturnType<typeof useBot>) {
	const guild = t.discord.createGuild();
	const general = guild.addChannel("general");
	t.discord.deliverGuild(guild);
	const ix = t.discord.slashCommand(general, guild.owner, "set", [
		sub("prefix", [{ type: 3, name: "to", value: "!" }]),
	]);
	const r = await t.discord.waitForInteractionResponse(ix);
	return r.data?.content as string;
}

describe("slash command mentions", () => {
	const t = useBot({ extraFeatures: ["uxSamples"] });

	it("carry the id Discord gave the command", async () => {
		await t.bot.waitForOutput(/slash commands: ids read/);
		const content = await setPrefixReply(t);
		expect(content).toContain(`</help:${idOf(t.discord, "help")}>`);
	});

	it("a second boot reads the same ids (registration keeps them)", async () => {
		const before = idOf(t.discord, "help");
		await t.bot.restart();
		await t.bot.waitForOutput(/(slash commands: ids read[\s\S]*){2}/);
		expect(idOf(t.discord, "help")).toBe(before);
		expect(await setPrefixReply(t)).toContain(`</help:${before}>`);
	});
});

describe("slash command mentions, two bot processes", () => {
	const t = useBot({
		extraFeatures: ["uxSamples"],
		shards: 2,
		botProcesses: 2,
	});

	it("every process knows the ids, not only the one that registers", async () => {
		await t.bot.waitForOutput(/(slash commands: ids read[\s\S]*){2}/);
		const id = idOf(t.discord, "help");
		// guilds are spread over the processes: try a few, so both answer at least once
		for (let i = 0; i < 4; i++)
			expect(await setPrefixReply(t)).toContain(`</help:${id}>`);
	});
});
