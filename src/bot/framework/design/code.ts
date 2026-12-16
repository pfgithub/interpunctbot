// A design as a code (design.ts): "ipd1." then its JSON, deflated and in base64url, and
// links to the website's editor opened on one.

import { str } from "../text-tree";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import { DESIGN_PREFIX } from "../design-code";
import type { Design } from "../design";
import { checkDesign } from "./check";
import type { Catalog, PlainLike } from "../i18n";
import { Text } from "../markup";
import { Plain } from "../i18n";

/** where the editor is (the demo opens its own) */
const EDITOR_URL = "https://interpunct.info/editor";

/** a code inflates to at most this many bytes of JSON */
const MAX_JSON_BYTES = 64 * 1024;
/** the longest editor link put in a message or a form's text; a longer one links the bare editor */
const MAX_EDITOR_LINK = 3000;

export function isDesignCode(text: string): boolean {
	return text.trim().startsWith(DESIGN_PREFIX);
}

/** The design in a code from the editor, or why it can't be read (in `t`'s words). */
export function readDesignCode(t: Catalog, code: string): Design | Plain {
	const body = code.trim().slice(DESIGN_PREFIX.length).replace(/\s+/g, "");
	let raw: unknown;
	try {
		const json = inflateRawSync(Buffer.from(body, "base64url"), {
			maxOutputLength: MAX_JSON_BYTES,
		}).toString("utf-8");
		raw = JSON.parse(json);
	} catch {
		return t.framework.design.brokenCode;
	}
	return checkDesign(t, raw);
}

export function designCode(design: Design): string {
	return (
		DESIGN_PREFIX +
		deflateRawSync(Buffer.from(JSON.stringify(design), "utf-8"), {
			level: 9,
		}).toString("base64url")
	);
}

/** The editor, opened on `design`. */
export function editorLink(design: Design): string {
	return `${EDITOR_URL}#${designCode(design)}`;
}

/**
 * A markdown link to the editor opened on `design`; to the bare editor if that link would
 * be too long for a message or a form's text.
 */
export function editorMarkdown(label: PlainLike, design: Design): Text {
	const link = editorLink(design);
	const url = link.length <= MAX_EDITOR_LINK ? link : EDITOR_URL;
	// the label as written, inside the link's brackets
	return new Text({
		k: "seq",
		nodes: [
			str("["),
			label instanceof Plain ? label.node : str(label),
			str(`](${url})`),
		],
	});
}
