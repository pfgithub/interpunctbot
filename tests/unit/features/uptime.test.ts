// src/bot/features/fun/info.ts: the uptime `ip!stats` shows.

import { expect, test } from "vitest";
import { uptimeText } from "../../../src/bot/features/fun/info";
import { ReadyTime } from "../../../src/bot/ready-time";

test("the time since the bot was last ready", () => {
	const ready = new ReadyTime();
	ready.mark(1_000);
	expect(uptimeText(61_000, ready)).toBe("1m:0.000s");
});

test("KNOWN BUG: before the first READY, the uptime counts from 1970", () => {
	expect(uptimeText(61_000, new ReadyTime())).toBe("1m:1.000s");
});
