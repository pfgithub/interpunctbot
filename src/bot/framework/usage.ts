// The names framework handlers are counted under (src/observability/command-usage.ts). They stay the same over
// time, so counts stay comparable with earlier data:
//   text command   its canonical name, aliases merged ("autodelete add channel")
//   slash command  "/" and its words ("/autodelete add channel")
//   element        its kind, or its usageKey (ported button games keep "GAME")
//   route          its custom_id prefix ("GRANTROLE")
//   modal submit   "modal", whoever handles it

import type { UsageCounts } from "../../observability/command-usage";
import type { Command } from "./command";
import type { AnyElement } from "./elements";
import type { AnyRoute } from "./routes";

/** What handlers count with: invocations, results and feature events (ctx.count). */
export type UsageCounter = Pick<UsageCounts, "invocation" | "result" | "event">;

export const usageName = {
	text: (cmd: Command): string => cmd.name,
	slash: (path: readonly string[]): string => "/" + path.join(" "),
	element: (el: AnyElement): string => el.usageKey ?? el.kind,
	route: (r: AnyRoute): string => r.prefix,
	modal: "modal",
};
