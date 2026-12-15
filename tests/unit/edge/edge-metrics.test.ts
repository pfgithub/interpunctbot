// src/edge/edge-metrics.ts: the edge's metrics server.

import http from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it, vi } from "vitest";
import { startEdgeMetrics } from "../../../src/edge/edge-metrics";

describe("startEdgeMetrics", () => {
	it("logs a server that can't listen instead of throwing (the edge runs on without metrics)", async () => {
		const taken = http.createServer();
		await new Promise<void>((r) => taken.listen(0, "127.0.0.1", r));
		const port = (taken.address() as AddressInfo).port;
		const errors: string[] = [];
		const log = {
			error: (event: string) => void errors.push(event),
			warn() {},
			info() {},
			debug() {},
		};
		const server = startEdgeMetrics(port, log);
		await vi.waitFor(() => expect(errors).toEqual(["server failed"]));
		server.close();
		await new Promise((r) => taken.close(r));
	});
});
