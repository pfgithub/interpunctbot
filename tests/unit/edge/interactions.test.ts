// src/edge/interactions.ts: the edge times each interaction's answer and counts the
// unanswered and refused ones. The end-to-end check against the fake Discord is in
// tests/scenarios/edge.test.ts.

import { describe, expect, it } from "vitest";
import {
	InteractionTracker,
	interactionKind,
} from "../../../src/edge/interactions.ts";
import { render } from "../../../src/edge/edge-metrics";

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
