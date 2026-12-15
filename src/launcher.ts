// The bot's launcher (nix/module.nix runs it as interpunct.service): starts
// INTERPUNCT_BOT_PROCESSES bot processes (default 1), each with INTERPUNCT_BOT_PROCESS=i/n so it
// gets the shards with id % n == i from the edge (src/edge, which holds the token and runs the
// shards), and restarts any that exits. It also answers ip!stats across the processes.
import { fork, type ChildProcess } from "child_process";
import { appPath } from "./paths";
import { log, setLogShard } from "./observability/log";
import { env } from "./env";
import { logUnhandledRejections, onShutdown } from "./lib/shutdown";

// Bot processes get no __proto__ accessor and no code generation from strings (defence in
// depth; the bot must keep working under both). They also get this process's other node flags
// (--permission, …), except the right to start processes, which only the launcher needs.
// --disallow-code-generation-from-strings only if this process has it (nix/module.nix sets it):
// better-sqlite3 builds row objects with new Function, so SQLite (tests, development) can't run
// with it, Postgres can.
const execArgv = [
	"--disable-proto=delete",
	...process.execArgv.filter(
		(arg) =>
			!arg.startsWith("--inspect") &&
			arg !== "--allow-child-process" &&
			!arg.startsWith("--disable-proto"),
	),
];

setLogShard("manager");

if (!env.edgeSocketDir) {
	throw new Error(
		"INTERPUNCT_EDGE_SOCKET_DIR is not set: the bot runs behind the edge (src/edge)",
	);
}

const count = env.botProcesses;
const children = new Set<ChildProcess>();
const live = new Map<number, ChildProcess>();
// ip!stats (src/observability/process-stats.ts): a bot process asks for every process's numbers
type Collect = {
	from: number;
	id: number;
	replies: Map<number, unknown>;
	timer: NodeJS.Timeout;
};
const collecting = new Map<string, Collect>();
let nextCollect = 0;
const finish = (key: string) => {
	const c = collecting.get(key);
	if (!c) return;
	collecting.delete(key);
	clearTimeout(c.timer);
	live.get(c.from)?.send({
		t: "stats-result",
		id: c.id,
		data: [...c.replies.entries()]
			.sort(([a], [b]) => a - b)
			.map(([, d]) => d),
	});
};
const onChildMessage = (
	index: number,
	msg: { t?: string; id?: number; data?: unknown },
) => {
	if (msg?.t === "stats-request" && typeof msg.id === "number") {
		const key = String(nextCollect++);
		collecting.set(key, {
			from: index,
			id: msg.id,
			replies: new Map(),
			timer: setTimeout(() => finish(key), 3000),
		});
		for (const child of live.values())
			child.send({ t: "stats-collect", id: key });
	} else if (msg?.t === "stats-reply") {
		const c = collecting.get(String(msg.id));
		if (!c) return;
		c.replies.set(index, msg.data);
		if (c.replies.size >= live.size) finish(String(msg.id));
	}
};
let stopping = false;
const start = (index: number) => {
	const child = fork(appPath("built/src/bot/main.js"), [], {
		execArgv,
		// the launcher's environment, passed on (src/env.ts reads it in each process)
		// eslint-disable-next-line no-restricted-properties
		env: { ...process.env, INTERPUNCT_BOT_PROCESS: `${index}/${count}` },
	});
	children.add(child);
	live.set(index, child);
	log.info(`Launched bot process ${index}/${count}`);
	child.on("message", (msg: { t?: string; id?: number; data?: unknown }) =>
		onChildMessage(index, msg),
	);
	child.on("exit", (code) => {
		children.delete(child);
		if (live.get(index) === child) live.delete(index);
		if (stopping) return;
		log.error("bot process exited", { process: index, code });
		setTimeout(() => {
			if (!stopping) start(index);
		}, 5000);
	});
};
for (let i = 0; i < count; i++) start(i);
logUnhandledRejections();
// the bot processes get the signal too (systemd signals the whole service); pass it on for
// a launcher run by hand, and exit once they all have (each takes at most 10 s)
onShutdown(
	"launcher",
	() =>
		new Promise<void>((resolve) => {
			stopping = true;
			if (!children.size) return resolve();
			for (const c of children) {
				c.on("exit", () => !children.size && resolve());
				c.kill("SIGTERM");
			}
		}),
	20_000,
);
