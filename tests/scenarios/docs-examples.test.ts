// Runs every website example (src/docs/examples.ts) against the real bot; fails if one
// errors or gets no reply. With DOCS_EXAMPLES_OUT=<file> it also records the bot's real
// replies there, for the website's command pages (src/docs/sitegen.ts). The website build
// does that (npm run docs:examples); the output is a build product, never committed.

import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { ownGet } from "../../src/lib/safekeys";
import type { FakeChannel, FakeUser } from "../harness/fake-discord";
import {
	docsExamples,
	type DocsExample,
	type SlashOption,
} from "../../src/docs/examples";

const OUT = process.env.DOCS_EXAMPLES_OUT;
const EMOJI: Record<string, string> = {
	success: "✅",
	failure: "❌",
	error: "❌",
	warning: "⚠️",
	info: "ℹ️",
};

type Reply = {
	content: string;
	embeds: {
		title?: string;
		description?: string;
		fields?: { name: string; value: string }[];
	}[];
	buttons: string[];
	ephemeral: boolean;
};
type Recorded = {
	command: string;
	setup: string[];
	form: "slash" | "text";
	input: string;
	reply: Reply;
};

/** Redacted bot output → how it looks in Discord (mentions by name, emoji, no timestamps). */
function display(s: string): string {
	return s
		.replace(/<@!?<user:([^>]+)>>/g, "@$1")
		.replace(/<@&<role:([^>]+)>>/g, "@$1")
		.replace(/<#<channel:([^>]+)>>/g, "#$1")
		.replace(
			/<a?:(\w+):<id>>/g,
			(_m, name: string) => ownGet(EMOJI, name) ?? `:${name}:`,
		)
		.replace(/<t:\d+(:\w)?>/g, "(time)");
}

function slashText(name: string, options: SlashOption[] = []): string {
	const parts = ["/" + name];
	const walk = (opts: SlashOption[]) => {
		for (const o of opts) {
			if (o.type === 1 || o.type === 2) {
				parts.push(o.name);
				walk(o.options ?? []);
			} else parts.push(`${o.name}:${o.value}`);
		}
	};
	walk(options);
	return parts.join(" ");
}

describe("website examples", () => {
	const t = useBot();
	const recorded: Recorded[] = [];

	function world(ex: DocsExample) {
		const you = t.discord.makeUser("you");
		const member = t.discord.makeUser("member");
		const guild = t.discord.createGuild({
			owner: ex.asMember ? undefined : you,
		});
		const general = guild.addChannel("general");
		guild.addMember(member);
		if (ex.asMember) guild.addMember(you);
		t.discord.deliverGuild(guild);
		return { guild, general, you, member };
	}

	function toReply(body: any): Reply {
		const r = t.discord.redact(body ?? {});
		return {
			content: display(r.content ?? ""),
			embeds: (r.embeds ?? []).map((e: any) => ({
				...(e.title ? { title: display(e.title) } : {}),
				...(e.description
					? { description: display(e.description) }
					: {}),
				...(e.fields?.length
					? {
							fields: e.fields.map((f: any) => ({
								name: display(f.name),
								value: display(f.value),
							})),
						}
					: {}),
			})),
			buttons: (r.components ?? [])
				.flatMap((row: any) => row.components ?? [])
				.map((c: any) => c.label ?? c.emoji?.name ?? "")
				.filter(Boolean),
			ephemeral: ((r.flags ?? 0) & (1 << 6)) !== 0,
		};
	}

	async function prepare(
		ex: DocsExample,
		general: FakeChannel,
		member: FakeUser,
	) {
		// the bot creates the server's settings row on its first message there
		const start = t.discord.mark();
		t.discord.userSends(general, member, "ip!test");
		await t.discord.waitForBotMessage(general, { after: start });
		for (let i = 0; i < (ex.messagesBefore ?? 0); i++)
			t.discord.existingMessage(general, member, "message " + (i + 1));
	}

	for (const ex of docsExamples) {
		if (ex.slash) {
			const input = slashText(ex.slash.name, ex.slash.options);
			it(`${ex.command}: ${input}`, async () => {
				const { general, you, member } = world(ex);
				await prepare(ex, general, member);
				const ix = t.discord.slashCommand(
					general,
					you,
					ex.slash!.name,
					ex.slash!.options ?? [],
				);
				// the first response with something to show (skips defers and the "✓" placeholder)
				let reply: Reply | undefined;
				for (let n = 0; n < 4 && !reply; n++) {
					const r = await t.discord.waitForInteractionResponse(ix, {
						nth: n,
						timeout: 5000,
					});
					const data = r.data;
					if (
						data &&
						(data.content || data.embeds?.length) &&
						data.content !== "✓"
					)
						reply = toReply(data);
				}
				expect(reply, "the bot replied").toBeDefined();
				recorded.push({
					command: ex.command,
					setup: ex.setup ?? [],
					form: "slash",
					input,
					reply: reply!,
				});
			});
		}
		if (ex.text) {
			const input = "ip!" + ex.text.replace(/\{#general\}/g, "#general");
			it(`${ex.command}: ${input}`, async () => {
				const { general, you, member } = world(ex);
				await prepare(ex, general, member);
				const before = new Set(
					t.discord.botMessagesIn(general).map((m) => m.id),
				);
				const start = t.discord.mark();
				t.discord.userSends(
					general,
					you,
					"ip!" +
						ex.text!.replace(/\{#general\}/g, `<#${general.id}>`),
				);
				await t.discord.waitForBotMessage(general, { after: start });
				// the reply is the first of the bot's new messages still there once it has
				// gone quiet: purge's progress message comes first and is deleted
				for (let calls = -1; calls !== t.discord.calls.length;) {
					calls = t.discord.calls.length;
					await new Promise((r) => setTimeout(r, 300));
				}
				const msg = t.discord
					.botMessagesIn(general)
					.find((m) => !before.has(m.id));
				expect(msg, "the bot replied").toBeDefined();
				recorded.push({
					command: ex.command,
					setup: ex.setup ?? [],
					form: "text",
					input,
					reply: toReply(msg),
				});
			});
		}
	}

	it("records the replies for the website", () => {
		expect(recorded.length, "every example ran").toBe(
			docsExamples.reduce(
				(n, ex) => n + (ex.slash ? 1 : 0) + (ex.text ? 1 : 0),
				0,
			),
		);
		if (!OUT) return;
		const sorted = [...recorded].sort(
			(a, b) =>
				a.command.localeCompare(b.command) ||
				a.form.localeCompare(b.form) ||
				a.input.localeCompare(b.input),
		);
		fs.mkdirSync(path.dirname(path.resolve(OUT)), { recursive: true });
		fs.writeFileSync(
			path.resolve(OUT),
			JSON.stringify(sorted, null, "\t") + "\n",
		);
	});
});
