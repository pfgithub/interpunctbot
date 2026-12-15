// Unit tests for what the edge measures from the traffic it relays: interaction latency
// (src/edge/interactions.ts) and guild counts (src/edge/guilds.ts, src/edge/gateway.ts). The end-to-end check
// against the fake Discord is in tests/scenarios/edge.test.ts.

import http from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it, vi } from "vitest";
import { createGatewayRelay } from "../../../src/edge/gateway.ts";
import { GuildCounter } from "../../../src/edge/guilds.ts";
import {
	InteractionTracker,
	interactionKind,
} from "../../../src/edge/interactions.ts";
import {
	guilds,
	render,
	startEdgeMetrics,
} from "../../../src/edge/edge-metrics";

function value(series: string): number {
	const line = render()
		.split("\n")
		.find((l) => l.startsWith(series + " "));
	return line ? Number(line.slice(series.length + 1)) : 0;
}

describe("interaction tracker", () => {
	it("labels interactions by type", () => {
		expect(interactionKind({ type: 2, data: { type: 1 } })).toBe("slash");
		expect(interactionKind({ type: 2, data: { type: 3 } })).toBe(
			"context_menu",
		);
		expect(interactionKind({ type: 3 })).toBe("component");
		expect(interactionKind({ type: 4 })).toBe("autocomplete");
		expect(interactionKind({ type: 5 })).toBe("modal");
		expect(interactionKind(null)).toBe("other");
	});

	it("times the response, and counts unanswered interactions after 15 minutes", () => {
		let now = 0;
		const tracker = new InteractionTracker(() => now);
		const okSeries = `interpunct_edge_interactions_total{type="component",result="ok"}`;
		const lateSeries = `interpunct_edge_interactions_total{type="modal",result="unanswered"}`;
		const ok0 = value(okSeries);
		const late0 = value(lateSeries);
		const count0 = value(
			`interpunct_edge_interaction_response_seconds_count{type="component",response="deferred_message_update"}`,
		);

		tracker.received({ id: "1", type: 3 });
		tracker.received({ id: "2", type: 5 });
		now = 1200;
		tracker.responded("1", {
			callbackType: 6,
			status: 204,
			code: undefined,
		});
		// a second response, or one for an interaction never seen, isn't counted
		tracker.responded("1", { callbackType: 6, status: 400, code: 40060 });
		tracker.responded("3", {
			callbackType: 4,
			status: 200,
			code: undefined,
		});
		expect(value(okSeries) - ok0).toBe(1);
		expect(
			value(
				`interpunct_edge_interaction_response_seconds_count{type="component",response="deferred_message_update"}`,
			) - count0,
		).toBe(1);
		expect(
			value(
				`interpunct_edge_interaction_response_seconds_bucket{type="component",response="deferred_message_update",le="1"}`,
			),
		).toBe(0);

		now = 14 * 60_000;
		tracker.sweep();
		expect(value(lateSeries) - late0).toBe(0);
		now = 16 * 60_000;
		tracker.sweep();
		expect(value(lateSeries) - late0).toBe(1);
		// forgotten
		tracker.responded("2", {
			callbackType: 4,
			status: 200,
			code: undefined,
		});
		expect(value(lateSeries) - late0).toBe(1);
	});

	it("knows each interaction token's channel for 15 minutes", () => {
		let now = 0;
		const tracker = new InteractionTracker(() => now);
		tracker.received({ id: "1", type: 3, token: "t1", channel_id: "50" });
		tracker.received({
			id: "2",
			type: 2,
			token: "t2",
			channel: { id: "60" },
		});
		expect(tracker.channelOf("t1")).toBe("50");
		expect(tracker.channelOf("t2")).toBe("60");
		expect(tracker.channelOf("t3")).toBeUndefined();
		// answering doesn't forget it: follow-ups use the token for 15 minutes
		tracker.responded("1", {
			callbackType: 6,
			status: 204,
			code: undefined,
		});
		expect(tracker.channelOf("t1")).toBe("50");
		now = 15 * 60_000 + 1;
		tracker.sweep();
		expect(tracker.channelOf("t1")).toBeUndefined();
	});

	it("forgets the oldest token's channel when 20,000 are known", () => {
		const tracker = new InteractionTracker(() => 0);
		for (let i = 0; i < 20_000; i++)
			tracker.received({ token: `t${i}`, channel_id: "50" });
		tracker.received({ token: "new", channel_id: "60" });
		expect(tracker.channelOf("new")).toBe("60");
		expect(tracker.channelOf("t0")).toBeUndefined();
		expect(tracker.channelOf("t1")).toBe("50");
	});

	it("counts a callback the policy refused as refused, not unanswered", () => {
		let now = 0;
		const tracker = new InteractionTracker(() => now);
		const refusedSeries = `interpunct_edge_interactions_total{type="slash",result="refused"}`;
		const lateSeries = `interpunct_edge_interactions_total{type="slash",result="unanswered"}`;
		const refused0 = value(refusedSeries);
		const late0 = value(lateSeries);
		tracker.received({ id: "9", type: 2, data: { type: 1 } });
		tracker.refused("9");
		now += 16 * 60_000;
		tracker.sweep();
		expect(value(refusedSeries) - refused0).toBe(1);
		expect(value(lateSeries) - late0).toBe(0);
	});
});

describe("guild counter", () => {
	it("counts READY's guilds, joins, outages and removals per shard", () => {
		const g = new GuildCounter();
		const joined0 = value(
			`interpunct_edge_guild_events_total{event="joined"}`,
		);
		const removed0 = value(
			`interpunct_edge_guild_events_total{event="removed"}`,
		);
		g.dispatch(7, "READY", { guilds: [{ id: "a" }, { id: "b" }] });
		expect(value(`interpunct_edge_guilds{shard="7"}`)).toBe(2);
		expect(value(`interpunct_edge_guilds_unavailable{shard="7"}`)).toBe(2);
		// the GUILD_CREATEs after READY aren't joins
		g.dispatch(7, "GUILD_CREATE", { id: "a", member_count: 10 });
		g.dispatch(7, "GUILD_CREATE", { id: "b", member_count: 5 });
		expect(value(`interpunct_edge_guilds_unavailable{shard="7"}`)).toBe(0);
		g.dispatch(7, "GUILD_CREATE", { id: "c", member_count: 1 });
		g.dispatch(7, "GUILD_MEMBER_ADD", { guild_id: "c" });
		expect(
			value(`interpunct_edge_guild_events_total{event="joined"}`) -
				joined0,
		).toBe(1);
		expect(value(`interpunct_edge_guilds{shard="7"}`)).toBe(3);
		// an outage keeps the guild; back from it, it isn't a join
		g.dispatch(7, "GUILD_DELETE", { id: "a", unavailable: true });
		expect(value(`interpunct_edge_guilds_unavailable{shard="7"}`)).toBe(1);
		g.dispatch(7, "GUILD_CREATE", { id: "a", member_count: 10 });
		g.dispatch(7, "GUILD_DELETE", { id: "b" });
		expect(
			value(`interpunct_edge_guild_events_total{event="joined"}`) -
				joined0,
		).toBe(1);
		expect(
			value(`interpunct_edge_guild_events_total{event="removed"}`) -
				removed0,
		).toBe(1);
		expect(value(`interpunct_edge_guilds{shard="7"}`)).toBe(2);
		// the shard's bot process left
		g.forgetShard(7);
		expect(value(`interpunct_edge_guilds{shard="7"}`)).toBe(0);
		g.close();
	});

	it("stops computing the gauges when its relay closes", async () => {
		const { server } = createGatewayRelay({
			token: "unused",
			upstream: "http://127.0.0.1:1/api",
			totalShards: 1,
		});
		await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
		// a series no counter knows: a live counter replaces the gauge at each render
		guilds.set({ shard: "99" }, 4);
		expect(value(`interpunct_edge_guilds{shard="99"}`)).toBe(0);
		await new Promise((r) => server.close(r));
		guilds.set({ shard: "99" }, 4);
		expect(value(`interpunct_edge_guilds{shard="99"}`)).toBe(4);
		guilds.clear();
	});
});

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
