import * as Discord from "discord.js";

/** What one bot process reports for ip!stats. */
export type ProcessStats = { ids: number[], guilds: number, users: number };

function localStats(client: Discord.Client): ProcessStats {
	return {
		ids: client.shard?.ids ?? [...client.ws.shards.keys()],
		guilds: client.guilds.cache.size,
		users: client.users.cache.size,
	};
}

// Behind the edge, the launcher (src/shardmanager.ts) collects these over its IPC channel:
//   bot → launcher  {t: "stats-request", id}
//   launcher → every bot  {t: "stats-collect", id};  bot → launcher  {t: "stats-reply", id, data}
//   launcher → asking bot  {t: "stats-result", id, data: ProcessStats[]}
let statsClient: Discord.Client | undefined;
let nextRequest = 0;
const pending = new Map<number, (data: ProcessStats[]) => void>();

/** Answers the launcher's stats requests (call once, behind the edge). */
export function initProcessStats(client: Discord.Client): void {
	statsClient = client;
	if (!process.send) return;
	process.on("message", (msg: {t?: string, id?: number, data?: ProcessStats[]}) => {
		if (msg?.t === "stats-collect" && statsClient) {
			process.send?.({t: "stats-reply", id: msg.id, data: localStats(statsClient)});
		} else if (msg?.t === "stats-result" && typeof msg.id === "number") {
			pending.get(msg.id)?.(msg.data ?? []);
			pending.delete(msg.id);
		}
	});
}

/** Every bot process's stats (this one only if there's no way to ask the others). */
export async function allProcessStats(client: Discord.Client): Promise<ProcessStats[]> {
	if (client.shard) {
		// fetchClientValues reads properties; broadcastEval would eval() a string
		// in every shard, which shards can't (--disallow-code-generation-from-strings)
		const [ids, guilds, users] = await Promise.all([
			client.shard.fetchClientValues("shard.ids") as Promise<(number[] | undefined)[]>,
			client.shard.fetchClientValues("guilds.cache.size") as Promise<number[]>,
			client.shard.fetchClientValues("users.cache.size") as Promise<number[]>,
		]);
		return ids.map((shardIds, i) => ({ids: shardIds ?? [-1], guilds: guilds[i], users: users[i]}));
	}
	if (process.send && statsClient === client) {
		const id = nextRequest++;
		return await new Promise<ProcessStats[]>(resolve => {
			const timer = setTimeout(() => {
				pending.delete(id);
				resolve([localStats(client)]);
			}, 5000);
			pending.set(id, data => {
				clearTimeout(timer);
				resolve(data);
			});
			process.send!({t: "stats-request", id});
		});
	}
	return [localStats(client)];
}

export async function getGuilds(client: Discord.Client): Promise<number> {
	try {
		return (await allProcessStats(client)).reduce((t, s) => t + s.guilds, 0);
	} catch (e) {
		return -1;
	}
}

export async function getMembers(client: Discord.Client): Promise<number> {
	try {
		return (await allProcessStats(client)).reduce((t, s) => t + s.users, 0);
	} catch (e) {
		return -1;
	}
}
