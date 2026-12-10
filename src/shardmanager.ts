import { ShardingManager } from "discord.js";
import { readToken } from "./config";
import { promises as fs } from "fs";
import * as path from "path";
import { appPath, statePath } from "./paths";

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
	// Shards always run without the __proto__ accessor (defence in depth; the bot must
	// keep working under it, the test harness runs with it too). They also get this
	// process's other node flags (--permission, …), except the right to start
	// processes, which only the manager needs.
	execArgv: [
		"--disable-proto=delete",
		...process.execArgv.filter(arg =>
			!arg.startsWith("--inspect") && arg !== "--allow-child-process" && !arg.startsWith("--disable-proto")),
	],
});

manager.spawn({timeout: -1}).catch(e => console.log("spawn error", e));
manager.on("shardCreate", shard => {
	console.log(`Launched shard ${shard.id}`);
	// shard.
shard.on("error", e => console.log("shard error", e));
});

async function cleanLogs() {
	const logsDir = statePath("logs");
	const allLogs = await fs.readdir(logsDir);
	const rgx = /^\[(.+?)\]/;
	const rgx2 = /^!! \[ (.+?) /;
	const mustBePast = new Date().getTime() - 60 * 24 * 60 * 60 * 1000;
	for (const logFile of allLogs) {
		const fpath = path.join(logsDir, logFile);
		let initialtext;
		try {
			initialtext = await fs.readFile(fpath, "utf-8");
		}catch(e) {
			continue;
		}
		const allLines = initialtext.split("\n");
		let resIdx = allLines.length;
		let prevDeleteCount = 0;
		let index = -1;
		for (const line of allLines) {
			index++;
			if (index === 0 && line.startsWith("!! [")) {
				prevDeleteCount = +rgx2.exec(line)![1];
				continue;
			}
			const lineDate = rgx.exec(line);
			if (!lineDate) continue;
			const realDate = new Date(lineDate[1]).getTime();
			if (isNaN(realDate)) {
				resIdx = 0;
				break;
			}
			if (realDate > mustBePast) {
				resIdx = index;
				break;
			}
		}
		allLines.splice(0, resIdx);
		const tdelcount = prevDeleteCount + resIdx;
		if (tdelcount !== 0)
			allLines.unshift(
				"!! [ " +
					tdelcount +
					" messages were more than 60 days old and were trimmed from this log. https://interpunct.info/help/log ]",
			);
		const restext = allLines.join("\n");
		if (initialtext !== restext) await fs.writeFile(fpath, restext, "utf-8");
		console.log("Trimmed log", logFile);
	}
}
cleanLogs().catch(e => console.log("CleanLogs failed,", e));
