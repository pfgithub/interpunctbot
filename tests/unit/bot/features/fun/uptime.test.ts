// src/bot/features/fun/info.ts: the uptime `ip!stats` shows.

import { expect, test } from "vitest";
import { uptimeText } from "../../../../../src/bot/features/fun/info";
import { ReadyTime } from "../../../../../src/bot/framework/ready-time";

test("the time since the bot was last ready", () => {
	const ready = new ReadyTime();
	ready.mark(1_000);
	expect(uptimeText(61_000, ready)).toBe("1m:0.000s");
});

test("before the first READY, it says so", () => {
	expect(uptimeText(61_000, new ReadyTime())).toBe("not ready yet");
});
