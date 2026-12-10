import { ShardingManager } from "discord.js";
import { readToken } from "./config";
import { appPath } from "./paths";
import { log, setLogShard } from "./log";

// The manager doesn't hold or pass on the token: each shard reads it itself
// (readToken() in src/config.ts, from the systemd credential in production), so it
// never ends up in the shards' environment. This only checks that there is one.
if (!readToken())
	throw new Error(
		"Token not provided, bot cannot start. Configure in config/config.json",
	);
// Fixed at 10 for now (one ~0.5 GB process per shard; Discord's recommended count wouldn't
// fit in 8 GB). Phase 6 moves to several shards per process.
const totalShards = process.env.INTERPUNCT_TOTAL_SHARDS ? +process.env.INTERPUNCT_TOTAL_SHARDS : 10;
const manager = new ShardingManager(appPath("built/index.js"), {
	totalShards,
	// Shards always run without the __proto__ accessor and without code generation from
	// strings (defence in depth; the bot must keep working under both, the test harness
	// runs with them too). They also get this
	// process's other node flags (--permission, …), except the right to start
	// processes, which only the manager needs.
	execArgv: [
		"--disable-proto=delete",
		// no eval()/new Function(): nothing in the bot needs them (ip!eval is a joke
		// that pattern-matches; ip!stats uses fetchClientValues, not broadcastEval)
		"--disallow-code-generation-from-strings",
		...process.execArgv.filter(arg =>
			!arg.startsWith("--inspect") && arg !== "--allow-child-process" && !arg.startsWith("--disable-proto")
			&& arg !== "--disallow-code-generation-from-strings"),
	],
});

setLogShard("manager");
manager.spawn({timeout: -1}).catch(e => log.error("spawn error", {err: e}));
manager.on("shardCreate", shard => {
	log.info(`Launched shard ${shard.id}`);
	shard.on("error", e => log.error("shard error", {shard_id: shard.id, err: e}));
	// the manager respawns a shard whose process exited
	shard.on("death", p => log.error("shard process exited", {shard_id: shard.id, code: "exitCode" in p ? p.exitCode : undefined}));
});

