// Handing a message or a modal to the editor (demo/ui/editor/page.ts): the demo's "Open in
// editor" puts its JSON, and the names of the ids it mentions, in the editor's URL hash.

import { DESIGN_PREFIX } from "../../src/bot/framework/design-code.ts";
import type { Names } from "../../sim/flow/view.ts";

export type Shared = { doc: unknown; names?: Names };

/** The editor's address with `doc` in its hash (base64url of the JSON, UTF-8). */
export function editorLink(shared: Shared): string {
	return `/editor#${toBase64url(new TextEncoder().encode(JSON.stringify(shared)))}`;
}

/** What `editorLink` put in the hash, if the hash has it. */
export function readEditorLink(hash: string): Shared | undefined {
	const b64 = hash.replace(/^#/, "");
	if (!b64) return undefined;
	try {
		const bytes = fromBase64url(b64);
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

// A design code (src/bot/framework/design-code.ts): how a fancy message goes from the editor
// to Discord and back without a server. DESIGN_PREFIX, then the components' JSON, deflated,
// in base64url. The bot links to the editor with a code in the hash.

/** Bytes as base64url (no padding). */
function toBase64url(bytes: Uint8Array): string {
	let bin = "";
	// in chunks: fromCharCode takes its characters as arguments
	for (let i = 0; i < bytes.length; i += 0x8000)
		bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** base64url back to bytes; throws if it isn't base64. */
function fromBase64url(text: string): Uint8Array {
	const bin = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
	return Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
}

async function through(
	bytes: Uint8Array,
	stream: CompressionStream | DecompressionStream,
): Promise<Uint8Array> {
	const out = new Response(
		new Blob([bytes as BlobPart]).stream().pipeThrough(stream),
	);
	return new Uint8Array(await out.arrayBuffer());
}

/** The code for a components v2 message's components. */
export async function designCode(components: unknown[]): Promise<string> {
	const json = new TextEncoder().encode(JSON.stringify(components));
	return (
		DESIGN_PREFIX +
		toBase64url(await through(json, new CompressionStream("deflate-raw")))
	);
}

/** The components in a design code (or a hash holding one), if it reads. */
export async function readDesignCode(
	text: string,
): Promise<unknown[] | undefined> {
	const code = text.replace(/^#/, "").trim();
	if (!code.startsWith(DESIGN_PREFIX)) return undefined;
	try {
		const bytes = fromBase64url(code.slice(DESIGN_PREFIX.length));
		const json = await through(
			bytes,
			new DecompressionStream("deflate-raw"),
		);
		const parsed = JSON.parse(new TextDecoder().decode(json)) as unknown;
		return Array.isArray(parsed) ? parsed : undefined;
	} catch {
		return undefined;
	}
}
