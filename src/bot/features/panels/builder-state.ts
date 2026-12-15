// The /panel builder's state and messages, and the limits it keeps to.

import { MAX_CONTENT, type Design } from "../../framework";
import type { ChannelId, MessageId } from "../../../lib/snowflake";
import type { ButtonColor, PanelButton } from "./panel";

/** Buttons in one row: Discord's limit. */
export const ROW_WIDTH = 5;
/** The builder holds its preview too: 4 rows of 5 keep it under Discord's 40 components. */
export const MAX_BUTTONS = 20;
/** The plain text above the buttons: a message's content. */
export const MAX_TEXT = MAX_CONTENT;
/** the emoji menu: 24 emojis and "No emoji" */
export const MAX_EMOJIS = 24;
export const NONE = "none";
export const ON = 0x23a55a;

export type Emoji = { id: string; name: string };

export type State = {
	/** the text above the buttons; with a design, its texts (one per line) */
	text: string;
	/** a fancy message from the website, above the buttons (no link rows of its own: they're buttons) */
	design?: Design;
	buttons: PanelButton[];
	/** where Post and Post a copy go */
	channel: ChannelId;
	/** the posted message Save changes */
	posted?: { channel: ChannelId; message: MessageId; fancy?: true };
	/** the button whose page is open */
	pick?: number;
	/** what the last press did, under the preview */
	note?: string;
	emojis: Emoji[];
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
	| { t: "settings" };

/** The colors the menu offers, in its order. */
export const COLORS: { value: ButtonColor; label: string }[] = [
	{ value: "secondary", label: "Grey" },
	{ value: "primary", label: "Blurple" },
	{ value: "accept", label: "Green" },
	{ value: "deny", label: "Red" },
];
