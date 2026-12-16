// Error-report dedup keys (src/observability/report-error.ts): the same error from different
// routes (or timed-event kinds) is a separate report; ids don't split a report.

import { describe, expect, it } from "vitest";
import { errorFingerprint } from "../../../src/observability/report-error";

const STACK =
	"DiscordAPIError[50013]: Missing Permissions\n    at handleErrors (/nix/store/abc/built/node_modules/@discordjs/rest/dist/index.js:1:2)";

describe("errorFingerprint", () => {
	it("separates two routes that share the message and the stack location", () => {
		const close = errorFingerprint(
			"background",
			"Missing Permissions",
			STACK,
			{
				route: "close ticket",
			},
		);
		const react = errorFingerprint(
			"background",
			"Missing Permissions",
			STACK,
			{
				route: "handle reactions",
			},
		);
		expect(close).not.toBe(react);
		expect(
			errorFingerprint("timed-events", "x", STACK, { kind: "send_pm" }),
		).not.toBe(
			errorFingerprint("timed-events", "x", STACK, {
				kind: "delete_message",
			}),
		);
	});

	it("is the same for the same route whatever the ids, error code and install path", () => {
		const a = errorFingerprint("background", "Missing Permissions", STACK, {
			route: "close ticket",
			channel_id: "1",
			error_code: "abc",
		});
		const b = errorFingerprint(
			"background",
			"Missing Permissions",
			STACK.replace("/nix/store/abc", "/home/x"),
			{
				route: "close ticket",
				channel_id: "2",
				user_id: "3",
				error_code: "def",
			},
		);
		expect(a).toBe(b);
	});
});
