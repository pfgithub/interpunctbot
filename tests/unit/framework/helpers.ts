// Shared by the framework's unit tests: an in-memory `elements` table and a guild.

import { createRequire } from "node:module";
import path from "node:path";
import knexFactory from "knex";
import { ElementStore } from "../../../src/bot/framework/elements";

const require_ = createRequire(import.meta.url);
const migration = require_(
	path.resolve(__dirname, "../../../migrations/20261211120000_elements.js"),
) as { up(knex: unknown): Promise<void> };

/** A fresh SQLite database with the `elements` table (the real migration). */
export async function memoryDb() {
	const knex = knexFactory({
		client: "better-sqlite3",
		connection: { filename: ":memory:" },
		useNullAsDefault: true,
	});
	await migration.up(knex);
	return { knex, elements: new ElementStore(() => knex) };
}

export async function memoryElements(): Promise<ElementStore> {
	return (await memoryDb()).elements;
}

export const role = (
	id: string,
	name: string,
	position: number,
	permissions: bigint,
	mentionable = false,
) => ({ id, name, position, permissions: String(permissions), mentionable });

/** A GUILD_CREATE payload. */
export function guildPayload(opts: {
	id: string;
	ownerId: string;
	roles: ReturnType<typeof role>[];
	channels?: {
		id: string;
		type?: number;
		name?: string;
		parent_id?: string;
		permission_overwrites?: {
			id: string;
			type: number;
			allow: string;
			deny: string;
		}[];
	}[];
	botRoles?: string[];
	botId?: string;
	/** custom emoji ids */
	emojis?: string[];
}) {
	return {
		id: opts.id,
		name: "Guild",
		owner_id: opts.ownerId,
		roles: opts.roles,
		members: [
			{ user: { id: opts.botId ?? "100" }, roles: opts.botRoles ?? [] },
		],
		channels: (opts.channels ?? []).map((c) => ({ type: 0, ...c })),
		emojis: (opts.emojis ?? []).map((id) => ({ id, name: "e" + id })),
	};
}
