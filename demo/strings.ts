// The demo's string review (`npm run strings:review`, plans/string-review.md): the bot's
// user-facing strings (scripts/strings/extract.mts) with which ones the owner approved
// (strings/approved.txt), for the page to mark where they show. Saving a string writes its
// new text into the code; approving one adds it to strings/approved.txt.

import path from "node:path";
import { fileURLToPath } from "node:url";
import { type Entry, entryId, extract } from "../scripts/strings/extract.mts";
import { approve, readLedger, status } from "../scripts/strings/ledger.mts";
import { formatFiles, rewrite } from "../scripts/strings/rewrite.mts";
import type { StringsState, StringView } from "./socket-messages.ts";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export class StringReview {
	private catalog: Entry[] = [];
	/**
	 * The text each string edited since the bot was last built had then: what the page
	 * still shows until the rebuild, by the string's new id.
	 */
	private shown = new Map<string, string>();
	build: StringsState["build"] = "built";
	error?: string;

	constructor(private readonly root = REPO) {
		this.reload();
	}

	/** Read the strings from the code again. */
	reload(): void {
		this.catalog = extract({ root: this.root });
	}

	/** The bot was built from the code as it is: it shows the strings' new texts. */
	built(): void {
		this.shown.clear();
	}

	state(): StringsState {
		const { pending } = status(this.catalog, readLedger(this.root));
		const waiting = new Map(pending.map((p) => [p.id, p]));
		const strings: StringView[] = this.catalog.map((e) => {
			const p = waiting.get(e.id);
			const shownAs = this.shown.get(e.id);
			return {
				id: e.id,
				text: e.text,
				status: p ? "waiting" : "approved",
				...(p?.was !== undefined ? { was: p.was } : {}),
				...(shownAs !== undefined ? { shownAs } : {}),
				places: e.locations.map((l) => ({
					file: l.file,
					line: l.line,
					where: l.where,
				})),
			};
		});
		return {
			strings,
			waiting: pending.length,
			edited: this.shown.size,
			build: this.build,
			...(this.error ? { error: this.error } : {}),
		};
	}

	/**
	 * Write `text` in place of string `id` in the code (and approve it, with `andApprove`).
	 * Returns whether the code changed (the bot then needs a rebuild to show it).
	 */
	async save(
		id: string,
		text: string,
		andApprove: boolean,
	): Promise<boolean> {
		// the code may have changed since (an agent, git, an editor): read its places now
		this.reload();
		const entry = this.catalog.find((e) => e.id === id);
		if (!entry) throw new Error("that string isn't in the code anymore");
		let changed = false;
		if (text !== entry.text) {
			const files = rewrite(this.root, entry, text);
			await formatFiles(this.root, files);
			this.reload();
			const newId = entryId(text);
			const now = this.catalog.find((e) => e.id === newId);
			// what the running bot shows: the text it was built with
			if (now) this.shown.set(now.id, this.shown.get(id) ?? entry.text);
			this.shown.delete(id);
			changed = true;
			id = now?.id ?? id;
		}
		if (andApprove) this.approve([id]);
		return changed;
	}

	approve(ids: string[]): void {
		this.reload();
		approve(this.root, this.catalog, ids);
	}
}
