// The local/no-proto-key-lookup eslint rule (eslint-rules/no-proto-key-lookup.mjs)
// reports `obj[userKey]` reads on plain objects, and nothing else, in the fixture.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ESLint } from "eslint";
import tseslint from "typescript-eslint";

const root = join(import.meta.dirname, "..", "..", "..");
const fixture = join(root, "tests", "fixtures", "proto-key-lookup.ts");

describe("eslint rule local/no-proto-key-lookup", () => {
	it("flags exactly the lines marked // flagged", async () => {
		const rulePath = join(root, "eslint-rules", "no-proto-key-lookup.mjs");
		const local = ((await import(rulePath)) as { default: ESLint.Plugin })
			.default;
		const eslint = new ESLint({
			cwd: root,
			overrideConfigFile: true,
			overrideConfig: [
				{
					files: ["**/*.ts"],
					languageOptions: {
						parser: tseslint.parser,
						parserOptions: {
							project: "tests/tsconfig.json",
							tsconfigRootDir: root,
						},
					},
					plugins: { local },
					rules: { "local/no-proto-key-lookup": "error" },
				},
			],
		});
		const result = (await eslint.lintFiles([fixture]))[0]!;
		expect(
			result.messages.filter(
				(m) => m.ruleId !== "local/no-proto-key-lookup",
			),
		).toEqual([]);

		const expected = readFileSync(fixture, "utf8")
			.split("\n")
			.map((line, i) => (line.endsWith("// flagged") ? i + 1 : 0))
			.filter((n) => n !== 0);
		expect(expected.length).toBeGreaterThan(4);
		expect(result.messages.map((m) => m.line)).toEqual(expected);
	}, 60_000);
});
