// The /panel builder's state and messages, and the limits it keeps to.

import {
	MAX_CONTENT,
	MAX_ROW_BUTTONS,
	raw,
	readBox,
	treeText,
	type Catalog,
	type Design,
	type Text,
	type TextNode,
} from "../../framework";
import type { ChannelId, MessageId } from "../../../lib/snowflake";
import type { ButtonColor, PanelButton } from "./stored-panel";

/** The builder holds its preview too: 4 rows of buttons keep it under Discord's 40 components. */
export const MAX_BUTTONS = 4 * MAX_ROW_BUTTONS;
/** The plain text above the buttons: a message's content. */
export const MAX_TEXT = MAX_CONTENT;
/** A server emoji as the button page's menu lists it. */
export type Emoji = { id: string; name: string };

export type State = {
	/**
	 * the text above the buttons; with a design, its texts (one per line); without one, what
	 * was typed, which may be a design code that can't be read or a text too long to post
	 * (textProblem)
	 */
	text: string;
	/** a fancy message from the website, above the buttons (no link rows of its own: they're buttons) */
	design?: Design;
	buttons: PanelButton[];
	/** where Post and Post a copy go */
	channel: ChannelId;
	/** the posted message Save changes */
	posted?: { channel: ChannelId; message: MessageId; fancy?: true };
	/** members pick one of its roles: a role button takes off the others */
	one?: true;
	/** the button whose page is open */
	pick?: number;
	/**
	 * what the last press did, under the preview: its text's tree, or its markdown in a
	 * builder opened before notes were kept as trees
	 */
	note?: TextNode | string;
	/** the server's emojis the button page's emoji menu lists */
	emojis: Emoji[];
	/** how many more the server has than the menu lists */
	unlisted?: number;
	/** saved panels of the old editor */
	saved: SavedPanelRef[];
	/** opened from /settings: a way back to it */
	settings?: true;
};

/**
 * Whose a saved panel of the old editor is: the server's or the member's own. Stored as
 * "g" and "u" in the builder's state and in its select's values, so posted builders keep
 * working.
 */
export const SERVER_PANEL = "g";
export const MEMBER_PANEL = "u";
export type SavedPanelRef = {
	owner: typeof SERVER_PANEL | typeof MEMBER_PANEL;
	name: string;
};

/** A saved panel as the builder's select carries it: "<owner>:<name>". */
export const savedPanelValue = (p: SavedPanelRef): string =>
	`${p.owner}:${p.name}`;

/** The saved panel a select value names; undefined for anything else. */
export function readSavedPanelValue(value: string): SavedPanelRef | undefined {
	const [owner, ...rest] = value.split(":");
	if (owner !== SERVER_PANEL && owner !== MEMBER_PANEL) return undefined;
	return { owner, name: rest.join(":") };
}

export type BuilderMsg =
	| { t: "text" }
	| { t: "link" }
	| { t: "roles"; values: string[] }
	| { t: "pick"; i: number }
	| { t: "label" }
	| { t: "url" }
	| { t: "emoji"; values: string[] }
	/** the answer to "Type an emoji…" */
	| { t: "typedEmoji" }
	| { t: "color"; values: string[] }
	| { t: "role"; values: string[] }
	| { t: "move"; by: -1 | 1 }
	| { t: "remove" }
	| { t: "done" }
	| { t: "channel"; values: string[] }
	| { t: "post" }
	| { t: "save" }
	| { t: "copy" }
	| { t: "open"; values: string[] }
	/** the panel's options: ONE_OPTION, CHOOSER_OPTION */
	| { t: "options"; values: string[] }
	| { t: "settings" };

/** The options menu's values: members pick one role; a Choose roles button. */
export const ONE_OPTION = "one";
export const CHOOSER_OPTION = "chooser";

/** Whether the panel has a role button. */
export const hasRoleButtons = (s: Pick<State, "buttons">): boolean =>
	s.buttons.some((b) => b.action.kind === "role");

/** The colors the menu offers, in its order (their names: t.panels.view.colors). */
export const COLORS: readonly ButtonColor[] = [
	"secondary",
	"primary",
	"accept",
	"deny",
];

/** What's wrong with the builder's text (kept as it was typed), so it can't be posted. */
export function textProblem(t: Catalog, s: State): Text | undefined {
	if (s.design) return undefined;
	const box = readBox(t, s.text, (text) => text, ["buttons"]);
	if ("problem" in box) return box.problem;
	if (!box.design && box.text.length > MAX_TEXT)
		return t.panels.builder.textTooLong(MAX_TEXT);
	return undefined;
}

/** Markdown the builder keeps or adds (no words): shown as it is. */
export function storedMarkdown(markdown: string): Text {
	// eslint-disable-next-line local/no-unlocalized-text -- text already written, by the framework or the catalog
	return raw(markdown);
}

/** A note as the state keeps it (`State.note`), as text again. */
export function noteText(note: TextNode | string): Text {
	return typeof note === "string" ? storedMarkdown(note) : treeText(note);
}
