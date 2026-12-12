// Handing a message or a modal to the editor (demo/ui/editor.ts): the demo's "Open in
// editor" puts its JSON, and the names of the ids it mentions, in the editor's URL hash.

import type { Names } from "../flow/view.ts";

export type Shared = { doc: unknown; names?: Names };

/** The editor's address with `doc` in its hash (base64url of the JSON, UTF-8). */
export function editorLink(shared: Shared): string {
	const bytes = new TextEncoder().encode(JSON.stringify(shared));
	let bin = "";
	for (let i = 0; i < bytes.length; i += 0x8000)
		bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	const b64 = btoa(bin)
		.replace(/\+/g, "-")
		.replace(/\//g, "_")
		.replace(/=+$/, "");
	return `/editor#${b64}`;
}

/** What `editorLink` put in the hash, if the hash has it. */
export function readEditorLink(hash: string): Shared | undefined {
	const b64 = hash.replace(/^#/, "").replace(/-/g, "+").replace(/_/g, "/");
	if (!b64) return undefined;
	try {
		const bin = atob(b64);
		const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
		const shared = JSON.parse(new TextDecoder().decode(bytes)) as Shared;
		return shared && typeof shared === "object" && "doc" in shared
			? shared
			: undefined;
	} catch {
		return undefined;
	}
}

/** The names of the ids `json` mentions (a message's mentions, a select's defaults). */
export function namesIn(json: string, names: Names): Names {
	return Object.fromEntries(
		Object.entries(names).filter(([id]) => json.includes(id)),
	);
}
