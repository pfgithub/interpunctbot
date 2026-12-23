// ip!restart's marker: the restart command writes where its "Restarting…" message is,
// and the next bot process to become ready edits that message to say how long the restart
// took. Any bot process may be the one that reads it (the marker is in the shared state
// directory, and the edit goes over REST), so the first to delete the marker reports.

import { promises as fs } from "fs";
import { statePath } from "../../../paths";
import { emoji, userMarkdown, type Catalog, type Text } from "../../framework";

/** Where the restarting process leaves the marker. */
export const restartMarkerPath = (): string => statePath(".restarting");

/** The "Restarting…" message, and when the restart began. */
type Marker = { channelId: string; messageId: string; atMs: number };

/** The marker's contents; throws when they aren't one. */
function parseMarker(text: string): Marker {
	const v: unknown = JSON.parse(text);
	if (
		v &&
		typeof v === "object" &&
		"channelId" in v &&
		typeof v.channelId === "string" &&
		"messageId" in v &&
		typeof v.messageId === "string" &&
		"atMs" in v &&
		typeof v.atMs === "number"
	)
		return { channelId: v.channelId, messageId: v.messageId, atMs: v.atMs };
	throw new Error("the restart marker isn't one: " + text);
}

export async function writeRestartMarker(
	file: string,
	marker: Marker,
): Promise<void> {
	await fs.writeFile(file, JSON.stringify(marker), "utf-8");
}

/**
 * Edits the restart message, if this process is the first to find the marker. Nothing
 * when there's no marker (a start that wasn't an ip!restart).
 */
export async function reportRestart(
	file: string,
	edit: (channel: string, message: string, content: Text) => Promise<void>,
	now: number,
	t: Pick<Catalog, "debug" | "framework">,
): Promise<void> {
	let text: string;
	try {
		text = await fs.readFile(file, "utf-8");
		await fs.unlink(file);
	} catch (e) {
		if ((e as NodeJS.ErrnoException).code === "ENOENT") return;
		throw e;
	}
	const marker = parseMarker(text);
	await edit(
		marker.channelId,
		marker.messageId,
		t.debug.restart.restarted(
			// the bot's own emoji, as markdown
			userMarkdown(emoji("success")),
			// whole seconds: "2 seconds", not "2 seconds, 218ms"
			t.framework.format.duration(
				Math.max(1000, Math.round((now - marker.atMs) / 1000) * 1000),
			),
		),
	);
}
