// Saved panels: the `panels` table, one row per owner (a server, or a member for their own
// panels) and name, with the panel as JSON (`data`: a SavedPanel).

import { db } from "../../../db/connection";
import {
	arrayOf,
	literal,
	object,
	oneOf,
	readStored,
	snowflake,
	string,
	type Check,
} from "../../../db/stored-json";
import type { ButtonAction, SavedPanel } from "./stored-panel";

const ACTION: Check<ButtonAction> = oneOf(
	object({ kind: literal("nothing") }),
	object(
		{ kind: literal("role") },
		{ role_id: snowflake.role, role_name: string },
	),
	object({ kind: literal("link") }, { url: string }),
	object(
		{ kind: literal("show_panel") },
		{ panel: object({ owner: string, name: string }) },
	),
	object({ kind: literal("open_ticket") }),
	object({ kind: literal("choose") }),
	object({ kind: literal("unsupported") }),
);
const PANEL: Check<SavedPanel> = object(
	{
		rows: arrayOf(
			arrayOf(
				object(
					{
						color: oneOf(
							literal("primary"),
							literal("secondary"),
							literal("accept"),
							literal("deny"),
						),
						label: string,
						action: ACTION,
					},
					{ emoji: string, disabled: literal(true) },
				),
			),
		),
	},
	{ content: string },
);

/** How many saved panels the builder's menu lists. */
const RECENT_PANELS = 10;

function panels() {
	return db()("panels");
}

/** A saved panel in a list: who saved it last, and when (ms). */
export type PanelListing = {
	name: string;
	last_updated: number;
	created_by: string;
};

/** The owner's most recently saved panels (RECENT_PANELS of them), newest first. */
export async function recentPanels(ownerId: string): Promise<PanelListing[]> {
	const rows = (await panels()
		.select(["name", "last_updated", "created_by"])
		.where({ owner_id: ownerId })
		.orderBy("last_updated", "desc")
		.limit(RECENT_PANELS)) as PanelListing[];
	return rows.map((r) => ({ ...r, last_updated: Number(r.last_updated) }));
}

/** The owner's saved panel `name`, read through its check, and when it was saved (ms). */
export async function loadPanel(
	ownerId: string,
	name: string,
): Promise<{ panel: SavedPanel; lastUpdated: number } | undefined> {
	const [row] = (await panels()
		.select(["last_updated", "data"])
		.where({ owner_id: ownerId, name })) as {
		last_updated: number;
		data: unknown;
	}[];
	if (!row) return undefined;
	return {
		panel: readStored(row.data, PANEL, {
			fallback: { rows: [] },
			where: "panels.data",
			guildId: ownerId,
		}),
		lastUpdated: Number(row.last_updated),
	};
}
