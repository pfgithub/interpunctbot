// The editor's state, and the page elements it draws into.

import { $ } from "../../dom.ts";
import type { Names } from "../../../../sim/flow/view.ts";
import type { MountedCanvas } from "../canvas.tsx";
import { createKeys, type Doc } from "../model.ts";
import type { Field } from "../controls.ts";
import { createHistory } from "../history.ts";
import { sampleMessage } from "./documents.ts";

export const STORE = "components-editor";

/** What the editor shows and edits: the page's state, in one place. */
export type EditorState = {
	/** gives the document's parts their keys */
	keys: ReturnType<typeof createKeys>;
	/** the document's undo history (JSON snapshots) */
	history: ReturnType<typeof createHistory>;
	doc: Doc;
	/** the names of the ids the document mentions (users, roles, channels) */
	names: Names;
	/** the selected part's path ("" the message or modal itself), or null */
	selected: string | null;
	/** the string select whose options show (its key) */
	open: string | null;
	/** palette drops so far (a palette item's key changes after each) */
	drops: number;
	/** the popover's fields, for the part selected */
	fields: Field[];
	/** the canvas, once it has mounted */
	canvas: MountedCanvas | undefined;
	toastTimer: ReturnType<typeof setTimeout> | undefined;
};

/** The page's state as it starts. */
export function createEditorState(): EditorState {
	const partKeys = createKeys();
	return {
		keys: partKeys,
		history: createHistory(),
		doc: partKeys.assign(sampleMessage()),
		names: {},
		selected: null,
		open: null,
		drops: 0,
		fields: [],
		canvas: undefined,
		toastTimer: undefined,
	};
}

export const preview = $("#ed-preview");

export const pop = $("#ed-pop");
