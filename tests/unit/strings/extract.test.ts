// scripts/strings/extract.mts: which literals in the bot's code are user-facing strings.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { extract } from "../../../scripts/strings/extract.mts";

let root: string;
beforeEach(() => {
	root = fs.mkdtempSync(path.join(os.tmpdir(), "interpunct-strings-"));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

/** The texts extracted from `code`, as src/bot/features/x/a.ts. */
function texts(code: string, file = "src/bot/features/x/a.ts"): string[] {
	fs.mkdirSync(path.join(root, path.dirname(file)), { recursive: true });
	fs.writeFileSync(path.join(root, file), code);
	return extract({ root }).map((e) => e.text);
}

test("replies, errors, labels, placeholders and markup are strings; values are {}", () => {
	expect(
		texts(`
			fail("That channel isn't a text channel.");
			reply(raw(\`Slowmode for <#\${id}> \${result}.\`));
			const b = button({ label: "Cancel", style: "danger" });
			select({ placeholder: "Pick a game" });
			markup\`Only \${who} can \${what}.\`;
			throw new UserError("You can't do that here.");
		`),
	).toEqual([
		"That channel isn't a text channel.",
		"Slowmode for <#{}> {}.",
		"Cancel",
		"Pick a game",
		"Only {} can {}.",
		"You can't do that here.",
	]);
});

test("a slash command's description is a string; the rest of its docs is help", () => {
	expect(
		texts(`
			export const c = command({
				name: "slowmode set",
				aliases: ["slowmode"],
				docs: {
					path: "/help/channels/slowmode/set",
					description: "Set a channel's slowmode.",
					extendedDescription: "Discord's menu only offers a few values.",
					examples: ["slowmode set #general 5s"],
				},
				args: { channel: arg.channel({ description: "The channel to set it in" }) },
			});
		`),
	).toEqual(["Set a channel's slowmode.", "The channel to set it in"]);
});

test("logs, internal errors, routes, codes, ids and command names are not strings", () => {
	expect(
		texts(`
			log.warn("the cache is stale", { guild });
			guildLog.error("canceling the data deletion failed");
			throw new Error("refine: resolves after parsing");
			rest.call("GET /guilds/:guild");
			if (outcome === "saved reply") x();
			type Problem = "no category" | "full";
			const p: Problem = "no category";
			button({ id: "ticket close", label: "Close" });
			removed("autodelete add", "It's in the panel now.");
			const names = ["ticket ping", "ticket welcome"].map((n) => moved(n));
			command({ name: "ticket ping", run() {} });
		`),
	).toEqual(["Close", "It's in the panel now."]);
});

test("help pages, the help renderer and the website generator are left out", () => {
	texts(
		`docsPage({ title: "Channels", short: "Tools for keeping channels tidy." });`,
	);
	texts(`fail("Help text renderer.");`, "src/bot/framework/docs/x.ts");
	texts(`fail("Help page.");`, "src/bot/features/x/docs.ts");
	expect(texts(`fail("The website.");`, "src/bot/site/x.ts")).toEqual([]);
});

test("the same text in two places is one string with both places", () => {
	fs.mkdirSync(path.join(root, "src/bot/features/x"), { recursive: true });
	fs.writeFileSync(
		path.join(root, "src/bot/features/x/a.ts"),
		'fail("Try again.");\nfail("Try again.");\n',
	);
	const [e, ...rest] = extract({ root });
	expect(rest).toEqual([]);
	expect(e!.locations.map((l) => l.line)).toEqual([1, 2]);
	expect(e!.id).toMatch(/^[0-9a-f]{12}$/);
});

test("a slash group's commands, help page paths and camelCase command names aren't strings", () => {
	expect(
		texts(`
			slashGroup("msgs", "Welcome and goodbye messages.");
			const panel = { slash: { name: "msgs pinbottom" } };
			const open = { openedBy: { slash: "msgs setup" } };
			command({ name: "settings", run });
			["settings unknownCommandMessages"].map((n) => moved(n, general));
			new ArgError(\`no \${kind} given\`, { page: \`/arg/\${kind}/not-found\` });
		`),
	).toEqual(["Welcome and goodbye messages.", "no {} given"]);
});
