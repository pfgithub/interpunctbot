// A bot process: first the bot's emojis (src/bot/app-emojis.ts), whose ids the features use as
// they load, then the bot (./run.ts). Tests, the demo and --gen-docs don't read them.

import { loadAppEmojis } from "./app-emojis";
import { createRest, isFirstProcess } from "../transport/edge-client";

const skip =
	process.env.NODE_ENV === "test" || process.argv.includes("--gen-docs");

void (
	skip ? Promise.resolve() : loadAppEmojis(createRest(), isFirstProcess())
).then(() => import("./run"));
