// Preloaded into the bot process under test (node -r). Refuses every outgoing
// TCP connection that isn't to localhost, so tests can never reach real
// Discord, top.gg, pastebin, speedrun.com, etc. A blocked connection fails
// with an ECONNREFUSED-style error and is printed to stderr.
"use strict";
const net = require("node:net");

const LOCAL = new Set(["localhost", "127.0.0.1", "::1", "::ffff:127.0.0.1"]);
/** @type {Function} */
const origConnect = net.Socket.prototype.connect;

net.Socket.prototype.connect = function (...args) {
	let opts = args[0];
	if (Array.isArray(opts)) opts = opts[0]; // internal normalized form
	let host;
	if (opts && typeof opts === "object") {
		if (opts.path) return origConnect.apply(this, args); // unix socket
		host = opts.host ?? "localhost";
	} else if (typeof opts === "number" || typeof opts === "string") {
		host = typeof args[1] === "string" ? args[1] : "localhost";
	}
	if (host !== undefined && !LOCAL.has(host)) {
		/** @type {NodeJS.ErrnoException} */
		const err = new Error(
			`[no-network] blocked outgoing connection to ${host} during tests`,
		);
		err.code = "ECONNREFUSED";
		console.error(err.message);
		process.nextTick(() => this.destroy(err));
		return this;
	}
	return origConnect.apply(this, args);
};

// External HTTP stubs: the bot's fetch() calls to the hosts below go to the fake
// Discord server's /__external/<host><path> instead, where tests register responses
// with discord.external.set(...), and so do links to files posted in Discord. The bot uses the global fetch only; anything else
// (https.request, undici's own fetch) reaches the connect() check above and is refused.
const STUB_BASE = process.env.TEST_EXTERNAL_HTTP;
if (STUB_BASE) {
	const STUB_HOSTS = new Set([
		"pastebin.com",
		"www.speedrun.com",
		"speedrun.com",
		"opentdb.com",
		"inspirobot.me",
		"generated.inspirobot.me",
		"discord.bots.gg",
		"top.gg",
		"dummyimage.com",
	]);
	// Discord's CDN, for files posted in the fake only (the fake answers their links)
	const DISCORD_CDN = new Set(["cdn.discordapp.com", "media.discordapp.net"]);
	const origFetch = globalThis.fetch;
	globalThis.fetch = function (input, init) {
		const url = new URL(
			typeof input === "string" || input instanceof URL
				? input
				: input.url,
		);
		if (
			!STUB_HOSTS.has(url.hostname) &&
			!(
				DISCORD_CDN.has(url.hostname) &&
				url.pathname.startsWith("/attachments/")
			)
		)
			return origFetch.call(this, input, init);
		return origFetch.call(
			this,
			`${STUB_BASE}/__external/${url.hostname}${url.pathname}${url.search}`,
			init,
		);
	};
}
