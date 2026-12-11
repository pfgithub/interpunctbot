// Preloaded into the bot only when TEST_TIMER_SCALE is set (useBot({ timerScale })).
// Divides every setTimeout / setInterval delay of 1 s or more by the scale, so
// minute-long in-bot timers (vote, reaction ranking, spyfall joining) can be
// tested in seconds. Date.now() is NOT scaled, so anything that compares
// wall-clock times sees the real (short) elapsed time.
"use strict";
const scale = Number(process.env.TEST_TIMER_SCALE);
if (scale > 1) {
	const fix = (ms) =>
		typeof ms === "number" && ms >= 1000
			? Math.max(1, Math.round(ms / scale))
			: ms;
	const origTimeout = global.setTimeout;
	const origInterval = global.setInterval;
	global.setTimeout = function (fn, ms, ...args) {
		return origTimeout.call(this, fn, fix(ms), ...args);
	};
	global.setInterval = function (fn, ms, ...args) {
		return origInterval.call(this, fn, fix(ms), ...args);
	};
	// keep util.promisify(setTimeout) etc. working
	for (const k of Object.getOwnPropertySymbols(origTimeout))
		global.setTimeout[k] = origTimeout[k];
	// discord.js (collectors etc.) takes them from node:timers
	const timers = require("node:timers");
	timers.setTimeout = global.setTimeout;
	timers.setInterval = global.setInterval;
}
