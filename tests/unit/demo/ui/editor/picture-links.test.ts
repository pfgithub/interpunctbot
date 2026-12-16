// The editor's memory of pictures' signed links (demo/ui/editor/page/picture-links.ts).

import { afterEach, expect, it } from "vitest";
import {
	rememberPictureLinks,
	signedLinksIn,
} from "../../../../../demo/ui/editor/page/picture-links";
import {
	renderComponents,
	setPictureLinks,
} from "../../../../../demo/ui/render";
import { viewMessage } from "../../../helpers/view-message";

const FILE = "https://media.discordapp.net/attachments/1/2/map.webp";
const hex = (ms: number) => Math.floor(ms / 1000).toString(16);
const signed = (ms: number) => `${FILE}?ex=${hex(ms)}&is=0&hm=ab`;

/** A Storage in memory. */
function memory(): Storage {
	const m = new Map<string, string>();
	return {
		get length() {
			return m.size;
		},
		clear: () => m.clear(),
		getItem: (k) => m.get(k) ?? null,
		key: (i) => [...m.keys()][i] ?? null,
		removeItem: (k) => void m.delete(k),
		setItem: (k, v) => void m.set(k, v),
	};
}

afterEach(() => setPictureLinks(() => undefined));

it("finds the signed links that haven't run out, anywhere in a document", () => {
	const now = Date.now();
	const doc = {
		components: [
			{ type: 12, items: [{ media: { url: signed(now + 60_000) } }] },
			{ type: 11, media: { url: signed(now - 60_000) } },
			{ type: 11, media: { url: FILE } },
		],
	};
	expect(signedLinksIn(doc, now)).toEqual({ [FILE]: signed(now + 60_000) });
});

it("remembers a pasted link, so the same design from Discord, unsigned, still shows its picture", () => {
	const storage = memory();
	const link = signed(Date.now() + 3_600_000);
	rememberPictureLinks(
		{ components: [{ type: 11, media: { url: link } }] },
		storage,
	);
	// the design comes back without the signature, and the page is opened again
	rememberPictureLinks(null, storage);
	const components = [{ type: 12, items: [{ media: { url: FILE } }] }];
	const html = renderComponents(
		components,
		viewMessage({ id: "m", channelId: "c", components }),
		{ me: "1", now: Date.now(), names: {} },
	);
	expect(html).toContain(`src="${link.replaceAll("&", "&amp;")}"`);
});

it("forgets links that ran out", () => {
	const storage = memory();
	storage.setItem(
		"editor-picture-links",
		JSON.stringify({ [FILE]: signed(Date.now() - 1000) }),
	);
	rememberPictureLinks(null, storage);
	expect(JSON.parse(storage.getItem("editor-picture-links")!)).toEqual({});
});
