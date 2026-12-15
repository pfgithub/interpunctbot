import { expect, test } from "vitest";
import { botProcessFlags } from "../../src/launcher-flags";

test("bot processes get the launcher's flags but not the right to start processes", () => {
	expect(
		botProcessFlags([
			"--disable-proto=delete",
			"--enable-source-maps",
			"--permission",
			"--allow-fs-read=/app",
			"--allow-child-process",
			"--disallow-code-generation-from-strings",
			"--inspect=9229",
		]),
	).toEqual([
		"--disable-proto=delete",
		"--enable-source-maps",
		"--permission",
		"--allow-fs-read=/app",
		"--disallow-code-generation-from-strings",
	]);
});

test("bot processes get --disable-proto=delete even when the launcher hasn't it", () => {
	expect(botProcessFlags([])).toEqual(["--disable-proto=delete"]);
	expect(botProcessFlags(["--disable-proto=throw"])).toEqual([
		"--disable-proto=delete",
	]);
});
