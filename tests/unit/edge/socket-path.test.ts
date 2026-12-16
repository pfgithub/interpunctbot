// src/edge-protocol/socket-path.ts: unix sockets on Linux, named pipes of the same path on Windows.

import { afterEach, describe, expect, it } from "vitest";
import { edgeSocketPath } from "../../../src/edge-protocol/socket-path";

const platform = process.platform;
function onPlatform(p: NodeJS.Platform) {
	Object.defineProperty(process, "platform", { value: p });
}
afterEach(() => onPlatform(platform));

describe("edgeSocketPath", () => {
	it("is <dir>/<name>.sock on Linux", () => {
		onPlatform("linux");
		expect(edgeSocketPath("/run/interpunct-edge", "rest")).toBe(
			"/run/interpunct-edge/rest.sock",
		);
	});
	it("is a named pipe on Windows", () => {
		onPlatform("win32");
		expect(
			edgeSocketPath(
				"C:\\Users\\me\\AppData\\Local\\Temp\\x\\edge",
				"gateway",
			),
		).toBe(
			"\\\\?\\pipe\\C:\\Users\\me\\AppData\\Local\\Temp\\x\\edge\\gateway.sock",
		);
	});
});
