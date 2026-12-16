// The connection to the demo server (demo/server.ts), and running what the user does there.

import { $ } from "../dom.ts";
import type { Step } from "../../../sim/flow/format.ts";
import type { ClientMessage } from "../../socket-messages.ts";
import type { PageState } from "./page-state.ts";

export const ws = new WebSocket(`ws://${location.host}/ws`);

export function send(m: ClientMessage): void {
	ws.send(JSON.stringify(m));
}

ws.addEventListener("close", () => {
	$("#status").textContent = "disconnected: is npm run demo still running?";
	$("#status").classList.add("bad");
});

/** Run a user action as a flow step (on both sides, or the one acted on). */
export function act(ui: PageState, step: Step, side?: number): void {
	send({
		type: "step",
		step: { as: ui.me, in: ui.channelKey, ...step },
		...(!ui.mirror ? { side: side ?? Math.max(ui.docked, 0) } : {}),
	});
}
