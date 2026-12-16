// The signed links of pictures posted in Discord that the editor has seen, so its preview can
// show them. A design keeps a picture's link without its signature, which a browser can't
// load (demo/ui/render.ts); a fresh Copy Media Link is signed for about a day. Pasted into
// the editor once, the picture shows in the preview while the signature lasts, also when the
// same design comes back from Discord (Edit message's link) without it. Kept in localStorage.

import { discordFile, setPictureLinks } from "../../render.ts";
import { ownGet } from "../../../../src/lib/safekeys.ts";

const STORE = "editor-picture-links";

/** unsigned link → signed link */
type Known = Record<string, string>;

function read(storage: Storage): Known {
	try {
		const raw = JSON.parse(storage.getItem(STORE) ?? "{}") as unknown;
		return raw && typeof raw === "object" ? (raw as Known) : {};
	} catch {
		return {};
	}
}

/** The signed links of Discord files in `doc` (any JSON), by their unsigned link. */
export function signedLinksIn(doc: unknown, now: number): Known {
	const found: Known = {};
	const visit = (v: unknown) => {
		if (typeof v === "string") {
			const f = discordFile(v);
			if (f?.expires && f.expires > now) found[f.unsigned] = v;
		} else if (Array.isArray(v)) v.forEach(visit);
		else if (v && typeof v === "object") Object.values(v).forEach(visit);
	};
	visit(doc);
	return found;
}

/**
 * Remembers the signed links in `doc` and forgets the ones that ran out; the preview then
 * draws a picture with the signed link it knows.
 */
export function rememberPictureLinks(doc: unknown, storage: Storage): void {
	const now = Date.now();
	const known: Known = { ...read(storage), ...signedLinksIn(doc, now) };
	for (const [unsigned, signed] of Object.entries(known))
		if (!((discordFile(signed)?.expires ?? 0) > now))
			delete known[unsigned];
	storage.setItem(STORE, JSON.stringify(known));
	setPictureLinks((unsigned) => ownGet(known, unsigned));
}
