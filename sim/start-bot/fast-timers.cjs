// Preloaded into the bot only when TEST_TIMER_SCALE is set (useBot({ timerScale })).
// Divides every setTimeout / setInterval delay of 1 s or more by the scale, so
// minute-long in-bot timers (reaction ranking) can be
// tested in seconds. Date.now() is NOT scaled, so anything that compares
// wall-clock times sees the real (short) elapsed time.
//
// Only the bot's own timers are scaled.
// Libraries' safety timeouts keep their length: the knex pool's 60 s acquire and
// 30 s connect timeouts, @discordjs/rest's 15 s request timeout and the gateway's
// 15 s timeouts would be a fraction of a second at 120x, and a busy machine trips
// them (a query fails with KnexTimeoutError, a REST call is aborted and retried).
"use strict";
const scale = Number(process.env.TEST_TIMER_SCALE);
if (scale > 1) {
	/** The frame that called setTimeout / setInterval. */
	const caller = () =>
		(new Error().stack ?? "")
			.split("\n")
			.slice(1)
			.find((l) => !l.includes(__filename) && !l.includes("(node:")) ??
		"";
	const fix = (ms) => {
		if (typeof ms !== "number" || ms < 1000) return ms;
		const at = caller();
		const ours = !/[\\/]node_modules[\\/]/.test(at);
		return ours ? Math.max(1, Math.round(ms / scale)) : ms;
	};
	// replaced with functions of the same calls; their types (overloads, __promisify__)
	// aren't restated here
	/** @type {any} */
	const g = global;
	/** @type {Function} */
	const origTimeout = global.setTimeout;
	/** @type {Function} */
	const origInterval = global.setInterval;
	g.setTimeout = function (/** @type {unknown[]} */ ...args) {
		const [fn, ms, ...rest] = args;
		return origTimeout.call(this, fn, fix(ms), ...rest);
	};
	g.setInterval = function (/** @type {unknown[]} */ ...args) {
		const [fn, ms, ...rest] = args;
		return origInterval.call(this, fn, fix(ms), ...rest);
	};
	// keep util.promisify(setTimeout) etc. working
	for (const k of Object.getOwnPropertySymbols(origTimeout))
		g.setTimeout[k] = /** @type {any} */ (origTimeout)[k];
	// for code that takes them from node:timers
	const timers = require("node:timers");
	timers.setTimeout = global.setTimeout;
	timers.setInterval = global.setInterval;
}
