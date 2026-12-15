// src/edge/guilds.ts and src/edge/gateway.ts: the edge counts the guilds of each shard
// from the gateway events it relays.

import { describe, expect, it } from "vitest";
import { createGatewayRelay } from "../../../src/edge/gateway.ts";
import { GuildCounter } from "../../../src/edge/guilds.ts";
import { guilds, render } from "../../../src/edge/edge-metrics";

function value(series: string): number {
	const line = render()
		.split("\n")
		.find((l) => l.startsWith(series + " "));
	return line ? Number(line.slice(series.length + 1)) : 0;
}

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

	it("KNOWN BUG: doesn't count a guild a fresh READY lacks as removed", () => {
		const g = new GuildCounter();
		const removed = () =>
			value(`interpunct_edge_guild_events_total{event="removed"}`);
		g.dispatch(8, "READY", { guilds: [{ id: "d" }, { id: "e" }] });
		const removed0 = removed();
		// a new session (not a resume): the bot was removed from "e" in between
		g.dispatch(8, "READY", { guilds: [{ id: "d" }] });
		expect(removed() - removed0).toBe(0);
		expect(value(`interpunct_edge_guilds{shard="8"}`)).toBe(1);
		g.forgetShard(8);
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
