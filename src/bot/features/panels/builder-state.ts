// The /panel builder's state and messages, and the limits it keeps to.

import type { Design } from "../../framework";
import type { ButtonColor, PanelButton } from "./panel";

/** Buttons in one row: Discord's limit. */
export const ROW_WIDTH = 5;
/** The builder holds its preview too: 4 rows of 5 keep it under Discord's 40 components. */
export const MAX_BUTTONS = 20;
export const MAX_TEXT = 2000;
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
	channel: string;
	/** the posted message Save changes */
	posted?: { channel: string; message: string; fancy?: true };
	/** the button whose page is open */
	pick?: number;
	/** what the last press did, under the preview */
	note?: string;
	emojis: Emoji[];
	/** saved panels of the old editor: "g" the server's, "u" the member's own */
	saved: { owner: "g" | "u"; name: string }[];
	/** opened from /settings: a way back to it */
	settings?: true;
};

export type Msg =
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
