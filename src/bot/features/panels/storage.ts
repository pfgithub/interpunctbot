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

/** Who saved the panel last and when; undefined if there is none by that name. */
export async function panelListing(
	ownerId: string,
	name: string,
): Promise<PanelListing | undefined> {
	const [row] = (await panels()
		.select(["last_updated", "created_by"])
		.where({ owner_id: ownerId, name })) as Omit<PanelListing, "name">[];
	return row && { ...row, name, last_updated: Number(row.last_updated) };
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

export async function insertPanel(
	ownerId: string,
	name: string,
	createdBy: string,
	now: number,
	panel: SavedPanel,
): Promise<void> {
	await panels().insert({
		owner_id: ownerId,
		name,
		last_updated: now,
		created_by: createdBy,
		data: JSON.stringify(panel),
	});
}

export async function overwritePanel(
	ownerId: string,
	name: string,
	createdBy: string,
	now: number,
	panel: SavedPanel,
): Promise<void> {
	await panels()
		.where({ owner_id: ownerId, name })
		.update({
			last_updated: now,
			created_by: createdBy,
			data: JSON.stringify(panel),
		});
}
