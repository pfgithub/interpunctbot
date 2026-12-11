// Autoban: ban members who join with certain words in their name. The commands are here;
// the ban on join is src/events/autoban.ts, which src/bot/main.ts runs on every member join.

import type { Feature } from "../../framework";
import { commands } from "./commands";

export const autoban: Feature = { name: "autoban", commands };
