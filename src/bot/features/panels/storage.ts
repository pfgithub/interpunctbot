// Saved panels: the `panels` table, one row per owner (a server, or a member for their own
// panels) and name, with the panel as JSON (`data`: a SavedPanel).

import { globalKnex } from "../../../db/knex";
import type { SavedPanel } from "./panel";

function panels() {
	if (!globalKnex) throw new Error("no database configured");
	return globalKnex("panels");
}

/** A saved panel in a list: who saved it last, and when (ms). */
export type PanelListing = {
	name: string;
	last_updated: number;
	created_by: string;
};

/** The owner's ten most recently saved panels, newest first. */
export async function recentPanels(ownerId: string): Promise<PanelListing[]> {
	const rows = (await panels()
		.select(["name", "last_updated", "created_by"])
		.where({ owner_id: ownerId })
		.orderBy("last_updated", "desc")
		.limit(10)) as PanelListing[];
	return rows.map((r) => ({ ...r, last_updated: Number(r.last_updated) }));
}

export async function loadPanel(
	ownerId: string,
	name: string,
): Promise<{ panel: SavedPanel; lastUpdated: number } | undefined> {
	const [row] = (await panels()
		.select(["last_updated", "data"])
		.where({ owner_id: ownerId, name })) as {
		last_updated: number;
		data: string | SavedPanel;
	}[];
	if (!row) return undefined;
	return {
		// Postgres returns the json column parsed, SQLite as text
		panel:
			typeof row.data === "string"
				? (JSON.parse(row.data) as SavedPanel)
				: row.data,
		lastUpdated: Number(row.last_updated),
	};
}
