// Saved panels: the `panels` table, one row per owner (a server, or a member for their own
// panels) and name, with the panel as JSON (`data`: a SavedPanel).

import { db } from "../../../db/knex";
import {
	arrayOf,
	literal,
	object,
	oneOf,
	readStored,
	string,
	type Check,
} from "../../../db/stored-json";
import type { ButtonAction, SavedPanel } from "./panel";

const ACTION: Check<ButtonAction> = oneOf(
	object({ kind: literal("nothing") }),
	object({ kind: literal("role") }, { role_id: string, role_name: string }),
	object({ kind: literal("link") }, { url: string }),
	object(
		{ kind: literal("show_panel") },
		{ panel: object({ owner: string, name: string }) },
	),
	object({ kind: literal("open_ticket") }),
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

function panels() {
	return db()("panels");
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
		data: unknown;
	}[];
	if (!row) return undefined;
	return {
		panel: readStored(
			row.data,
			PANEL,
			{ rows: [] },
			"panels.data",
			ownerId,
		),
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
