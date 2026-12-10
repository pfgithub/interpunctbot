import { fork, type ChildProcess } from "child_process";
import { ShardingManager } from "discord.js";
import { readToken } from "./config";
import { appPath } from "./paths";
import { log, setLogShard } from "./log";

// Bot processes get no __proto__ accessor and no code generation from strings (defence in
// depth; the bot must keep working under both, the test harness runs with them too). They
// also get this process's other node flags (--permission, …), except the right to start
// processes, which only the manager needs.
const execArgv = [
	"--disable-proto=delete",
	// no eval()/new Function(): nothing in the bot needs them (ip!eval is a joke
	// that pattern-matches; ip!stats uses fetchClientValues, not broadcastEval)
	"--disallow-code-generation-from-strings",
	...process.execArgv.filter(arg =>
		!arg.startsWith("--inspect") && arg !== "--allow-child-process" && !arg.startsWith("--disable-proto")
		&& arg !== "--disallow-code-generation-from-strings"),
];

setLogShard("manager");

if (process.env.INTERPUNCT_EDGE_SOCKET_DIR) {
	// Behind the edge (src/edge, plans/modernization.md Phase 6): the edge has the token and
	// the shards; this starts INTERPUNCT_BOT_PROCESSES bot processes (default 1), each
	// getting the shards with id % processes == its index, and restarts any that exits.
	const count = Math.max(1, +(process.env.INTERPUNCT_BOT_PROCESSES ?? 1) || 1);
	// --disallow-code-generation-from-strings only if this process has it (nix/module.nix sets
	// it): better-sqlite3 builds row objects with new Function, so SQLite (tests, Phase 7)
	// can't run with it, Postgres can.
	const edgeExecArgv = process.execArgv.includes("--disallow-code-generation-from-strings")
		? execArgv
		: execArgv.filter(a => a !== "--disallow-code-generation-from-strings");
	const children = new Set<ChildProcess>();
	const live = new Map<number, ChildProcess>();
	// ip!stats (src/ShardHelper.ts): a bot process asks for every process's numbers
	type Collect = { from: number, id: number, replies: Map<number, unknown>, timer: NodeJS.Timeout };
	const collecting = new Map<string, Collect>();
	let nextCollect = 0;
	const finish = (key: string) => {
		const c = collecting.get(key);
		if (!c) return;
		collecting.delete(key);
		clearTimeout(c.timer);
		live.get(c.from)?.send({t: "stats-result", id: c.id, data: [...c.replies.entries()].sort(([a], [b]) => a - b).map(([, d]) => d)});
	};
	const onChildMessage = (index: number, msg: {t?: string, id?: number, data?: unknown}) => {
		if (msg?.t === "stats-request" && typeof msg.id === "number") {
			const key = String(nextCollect++);
			collecting.set(key, { from: index, id: msg.id, replies: new Map(), timer: setTimeout(() => finish(key), 3000) });
			for (const child of live.values()) child.send({t: "stats-collect", id: key});
		} else if (msg?.t === "stats-reply") {
			const c = collecting.get(String(msg.id));
			if (!c) return;
			c.replies.set(index, msg.data);
			if (c.replies.size >= live.size) finish(String(msg.id));
		}
	};
	let stopping = false;
	const start = (index: number) => {
		const child = fork(appPath("built/index.js"), [], {
			execArgv: edgeExecArgv,
			env: { ...process.env, INTERPUNCT_BOT_PROCESS: `${index}/${count}` },
		});
		children.add(child);
		live.set(index, child);
		log.info(`Launched bot process ${index}/${count}`);
		child.on("message", (msg: {t?: string, id?: number, data?: unknown}) => onChildMessage(index, msg));
		child.on("exit", code => {
			children.delete(child);
			if (live.get(index) === child) live.delete(index);
			if (stopping) return;
			log.error("bot process exited", {process: index, code});
			setTimeout(() => start(index), 5000);
		});
	};
	for (let i = 0; i < count; i++) start(i);
	const stop = () => {
		stopping = true;
		for (const c of children) c.kill("SIGTERM");
		if (!children.size) process.exit(0);
		for (const c of children) c.on("exit", () => !children.size && process.exit(0));
	};
	process.on("SIGTERM", stop);
	process.on("SIGINT", stop);
} else {
	// Without the edge: discord.js's ShardingManager, one process per shard. The manager
	// doesn't hold or pass on the token: each shard reads it itself (readToken() in
	// src/config.ts, from the systemd credential in production), so it never ends up in the
	// shards' environment. This only checks that there is one.
	if (!readToken())
		throw new Error(
			"Token not provided, bot cannot start. Configure in config/config.json",
		);
	// Fixed at 10 by default (one ~0.5 GB process per shard).
	const totalShards = process.env.INTERPUNCT_TOTAL_SHARDS ? +process.env.INTERPUNCT_TOTAL_SHARDS : 10;
	const manager = new ShardingManager(appPath("built/index.js"), { totalShards, execArgv });
	manager.spawn({timeout: -1}).catch(e => log.error("spawn error", {err: e}));
	manager.on("shardCreate", shard => {
		log.info(`Launched shard ${shard.id}`);
		shard.on("error", e => log.error("shard error", {shard_id: shard.id, err: e}));
		// the manager respawns a shard whose process exited
		shard.on("death", p => log.error("shard process exited", {shard_id: shard.id, code: "exitCode" in p ? p.exitCode : undefined}));
	});
}
