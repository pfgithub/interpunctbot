// The edge (src/edge) startBot runs in front of the bot, as in production.

import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { FakeDiscord } from "../fake-discord.ts";
import { edgeFlags } from "../node-flags.ts";
import { COVERAGE_DIR } from "./coverage.ts";
import type { Events } from "./events.ts";

/** This directory, with the preloads (no-network.cjs). */
const HERE = path.dirname(fileURLToPath(import.meta.url));

/** The running edge: its process, what it printed, and how to stop it. */
export type Edge = {
	proc: ChildProcess;
	socketDir: string;
	output(): string;
	stop(): Promise<void>;
};

/**
 * The edge, in front of the bot as in production: it has the token (its own credentials
 * directory), runs the gateway shards against the fake and proxies the bot's REST calls.
 * Resolves once it listens for the bot.
 */
export async function startEdge(o: {
	root: string;
	configDir: string;
	discord: FakeDiscord;
	events: Events;
	/** extra environment for the edge */
	env?: Record<string, string>;
}): Promise<Edge> {
	let out = "";
	const socketDir = path.join(o.configDir, "edge");
	const creds = path.join(o.configDir, "edge-credentials");
	fs.mkdirSync(creds);
	fs.writeFileSync(path.join(creds, "token"), o.discord.token + "\n");
	const proc = spawn(
		process.execPath,
		[
			...edgeFlags,
			"-r",
			path.join(HERE, "no-network.cjs"),
			path.join(o.root, "built", "src", "edge", "main.js"),
		],
		{
			cwd: o.root,
			env: {
				...process.env,
				CREDENTIALS_DIRECTORY: creds,
				DISCORD_API_URL: o.discord.apiUrl,
				INTERPUNCT_EDGE_SOCKET_DIR: socketDir,
				INTERPUNCT_TEST_EVENTS: o.events.socket,
				...(COVERAGE_DIR
					? { NODE_V8_COVERAGE: path.join(o.configDir, "coverage") }
					: {}),
				...o.env,
			},
			stdio: ["ignore", "pipe", "pipe"],
		},
	);
	// a demo ref older than the edgeListening event says so only in its output
	let printedListening = () => {};
	const onData = (b: Buffer) => {
		out += b.toString();
		if (/REST proxy listening/.test(out)) printedListening();
	};
	proc.stdout.on("data", onData);
	proc.stderr.on("data", onData);
	const stop = async () => {
		if (proc.exitCode == null && proc.signalCode == null) {
			const gone = new Promise((r) => proc.once("exit", r));
			proc.kill("SIGTERM");
			await gone;
		}
	};
	await new Promise<void>((resolve, reject) => {
		const listening = () => {
			if (!o.events.received.some((e) => e.event === "edgeListening"))
				return;
			o.events.listeners.delete(listening);
			resolve();
		};
		o.events.listeners.add(listening);
		printedListening = () => {
			o.events.listeners.delete(listening);
			resolve();
		};
		if (/REST proxy listening/.test(out)) printedListening();
		proc.once("exit", (code) => {
			o.events.listeners.delete(listening);
			reject(new Error(`edge exited (code ${code})\n${out}`));
		});
	});
	return { proc, socketDir, output: () => out, stop };
}
