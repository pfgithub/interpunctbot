// logCommand: the one line per command, ids and the command's name only.

import { afterEach, describe, expect, it, vi } from "vitest";
import { logCommand } from "../../../../src/bot/framework/command-log";

afterEach(() => vi.restoreAllMocks());

describe("logCommand", () => {
	it("writes the ids and the command, and leaves out a guild it doesn't have", () => {
		const lines: string[] = [];
		vi.spyOn(process.stdout, "write").mockImplementation((s) => {
			lines.push(String(s));
			return true;
		});
		logCommand({ guild: "1", channel: "2", user: "3", command: "/help" });
		logCommand({
			guild: undefined,
			channel: "4",
			user: "5",
			command: "unknown",
		});
		expect(lines).toEqual([
			"<6>commands: run guild=1 channel=2 user=3 command=/help\n",
			"<6>commands: run channel=4 user=5 command=unknown\n",
		]);
	});
});
