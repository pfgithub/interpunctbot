// A guild as a GUILD_CREATE payload, for the framework's unit tests.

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
