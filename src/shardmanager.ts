import { ShardingManager } from "discord.js";
import { globalConfig } from "./config";

if (globalConfig.token == null)
	throw new Error(
		"Token not provided, bot cannot start. Configure in config/config.json",
	);
const manager = new ShardingManager("built/index.js", {
	token: globalConfig.token,
	// Discord's recommended count (the old default was 40)
	totalShards: "auto",
	// defence in depth: shards run without the __proto__ accessor (the bot
	// must keep working under it; the test harness runs with it too)
	execArgv: ["--disable-proto=delete"],
});

manager.spawn({timeout: -1}).catch(e => console.log("spawn error", e));
manager.on("shardCreate", shard => {
	console.log(`Launched shard ${shard.id}`);
	// shard.
shard.on("error", e => console.log("shard error", e));
});
