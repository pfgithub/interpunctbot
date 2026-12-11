// Preloaded into the bot only when TEST_TIMER_SCALE is set (useBot({ timerScale })).
// Divides every setTimeout / setInterval delay of 1 s or more by the scale, so
// minute-long in-bot timers (vote, reaction ranking, spyfall joining) can be
// tested in seconds. Date.now() is NOT scaled, so anything that compares
// wall-clock times sees the real (short) elapsed time.
//
// Only the bot's own timers and the discord.js collectors it starts are scaled.
// Libraries' safety timeouts keep their length: the knex pool's 60 s acquire and
// 30 s connect timeouts, @discordjs/rest's 15 s request timeout and the gateway's
// 15 s timeouts would be a fraction of a second at 120x, and a busy machine trips
// them (a query fails with KnexTimeoutError, a REST call is aborted and retried).
"use strict";
const scale = Number(process.env.TEST_TIMER_SCALE);
if (scale > 1) {
	/** The frame that called setTimeout / setInterval. */
	const caller = () =>
		new Error().stack
			.split("\n")
			.slice(1)
			.find((l) => !l.includes(__filename) && !l.includes("(node:")) ??
		"";
	const fix = (ms) => {
		if (typeof ms !== "number" || ms < 1000) return ms;
		const at = caller();
		const ours =
			!/[\\/]node_modules[\\/]/.test(at) ||
			/[\\/]discord\.js[\\/]src[\\/]structures[\\/]interfaces[\\/]Collector\.js/.test(
				at,
			);
		return ours ? Math.max(1, Math.round(ms / scale)) : ms;
	};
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
