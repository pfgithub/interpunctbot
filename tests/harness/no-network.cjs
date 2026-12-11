// Preloaded into the bot process under test (node -r). Refuses every outgoing
// TCP connection that isn't to localhost, so tests can never reach real
// Discord, top.gg, pastebin, speedrun.com, etc. A blocked connection fails
// with an ECONNREFUSED-style error and is printed to stderr.
"use strict";
const net = require("node:net");

const LOCAL = new Set(["localhost", "127.0.0.1", "::1", "::ffff:127.0.0.1"]);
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

// External HTTP stubs: https requests to the hosts below are rewritten to plain
// http requests against the fake Discord server's /__external/<host><path>,
// where tests register responses with discord.external.set(...).
// (Covers node-fetch v2, which picks https.request at call time.)
const STUB_BASE = process.env.TEST_EXTERNAL_HTTP;
if (STUB_BASE) {
	const http = require("node:http");
	const https = require("node:https");
	const stub = new URL(STUB_BASE);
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
	const stubUrl = (url) =>
		`${STUB_BASE}/__external/${url.hostname}${url.pathname}${url.search}`;
	const rewrite = (orig) =>
		function (input, options, cb) {
			let url;
			if (typeof input === "string" || input instanceof URL) {
				url = new URL(input);
				if (typeof options === "function") {
					cb = options;
					options = {};
				}
				options = { ...(options || {}) };
			} else {
				options = { ...input };
				cb = typeof options === "function" ? options : cb;
				url = new URL(
					`https://${options.hostname || options.host}${options.path || "/"}`,
				);
				if (typeof arguments[1] === "function") cb = arguments[1];
			}
			if (!STUB_HOSTS.has(url.hostname))
				return orig.apply(this, arguments);
			const opts = {
				...options,
				protocol: "http:",
				hostname: stub.hostname,
				host: stub.hostname,
				port: stub.port,
				path: `/__external/${url.hostname}${url.pathname}${url.search}`,
				agent: undefined,
			};
			return http.request(opts, cb);
		};
	https.request = rewrite(https.request);
	https.get = function (...args) {
		const req = https.request(...args);
		req.end();
		return req;
	};

	// undici's fetch (discord.js downloads URL attachments with it) and the
	// global fetch: patched before the bot requires them.
	const wrapFetch = (orig) =>
		function (input, init) {
			const url = new URL(
				typeof input === "string" || input instanceof URL
					? input
					: input.url,
			);
			if (!STUB_HOSTS.has(url.hostname))
				return orig.call(this, input, init);
			return orig.call(this, stubUrl(url), init);
		};
	// discord.js has its own copy when its undici major differs from the bot's
	const resolveFrom = (name, dir) => {
		try {
			return require.resolve(name, { paths: [dir] });
		} catch {
			return undefined; // not installed: nothing to patch
		}
	};
	const discordJs = resolveFrom("discord.js", process.cwd());
	const undicis = new Set([
		resolveFrom("undici", process.cwd()),
		discordJs && resolveFrom("undici", require("path").dirname(discordJs)),
	]);
	for (const p of undicis) {
		if (!p) continue;
		const undici = require(p);
		undici.fetch = wrapFetch(undici.fetch);
	}
	if (globalThis.fetch) globalThis.fetch = wrapFetch(globalThis.fetch);
}
