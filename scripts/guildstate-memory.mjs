// Memory GuildState (src/transport/guilds.ts) keeps per guild: feeds it GUILD_CREATE
// payloads like a shard's identify burst and prints the heap growth per guild.
//
//   npm run build && node --expose-gc scripts/guildstate-memory.mjs [guilds]
//
// Each guild: 15 roles, 15 channels (a third with a topic), one @everyone overwrite per
// channel. B1 measured 6.76 KB per guild before names, topics and mentionable were kept,
// 8.46 after (+25 %, budget +30 %).

import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { GuildState } = require("../built/src/transport/guilds.js");

if (!global.gc) throw new Error("run with node --expose-gc");
const count = Number(process.argv[2] ?? 3000);
const handlers = new Map();
const core = {
	on(event, fn) {
		handlers.set(event, [...(handlers.get(event) ?? []), fn]);
	},
};
const emit = (event, data) => {
	for (const fn of handlers.get(event) ?? []) fn({ data, shardId: 0 });
};
const state = new GuildState(core);
emit("READY", {
	user: { id: "100000000000000001" },
	application: { id: "100000000000000001" },
	guilds: [],
});

let next = 200000000000000000n;
const id = () => String(next++);
global.gc();
const before = process.memoryUsage().heapUsed;
for (let g = 0; g < count; g++) {
	const guildId = id();
	emit("GUILD_CREATE", {
		id: guildId,
		name: "Server number " + g,
		owner_id: id(),
		members: [],
		roles: Array.from({ length: 15 }, (_, i) => ({
			id: i ? id() : guildId,
			name: "role name " + i,
			position: i,
			permissions: "1024",
			mentionable: false,
		})),
		channels: Array.from({ length: 15 }, (_, i) => ({
			id: id(),
			type: 0,
			name: "channel-name-" + i,
			topic: i % 3 ? null : "A channel topic that is a sentence long.",
			permission_overwrites: [
				{ id: guildId, type: 0, allow: "0", deny: "1024" },
			],
		})),
	});
}
global.gc();
const after = process.memoryUsage().heapUsed;
console.log(
	`${count} guilds: ${((after - before) / count / 1024).toFixed(2)} KB per guild (${state.size} known)`,
);
