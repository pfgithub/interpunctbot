// ip!restart's marker: the restart command writes where its "Restarting..." message is,
// and the next bot process to become ready edits that message to say how long the restart
// took. Any bot process may be the one that reads it (the marker is in the shared state
// directory, and the edit goes over REST), so the first to delete the marker reports.

import { promises as fs } from "fs";
import { durationFormat } from "../../../lib/duration-format";
import { statePath } from "../../../paths";
import { emoji } from "../../framework";

/** Where the restarting process leaves the marker. */
export const restartMarkerPath = (): string => statePath(".restarting");

/** The "Restarting..." message, and when the restart began. */
type Marker = { channelId: string; messageId: string; atMs: number };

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
	edit: (channel: string, message: string, content: string) => Promise<void>,
	now: number,
): Promise<void> {
	let text: string;
	try {
		text = await fs.readFile(file, "utf-8");
		await fs.unlink(file);
	} catch (e) {
		if ((e as NodeJS.ErrnoException).code === "ENOENT") return;
		throw e;
	}
	const marker = JSON.parse(text) as Marker;
	await edit(
		marker.channelId,
		marker.messageId,
		emoji("success") +
			" Bot restarted in " +
			durationFormat(now - marker.atMs) +
			".",
	);
}
