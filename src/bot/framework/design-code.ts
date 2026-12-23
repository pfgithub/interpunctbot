// What a design code is made of, without node:zlib, so the demo's editor (bundled for the
// browser) shares it with the bot (design.ts): the code's prefix and the bot's own parts a
// design can place.

/** A design code: this, then the components' JSON, deflated and in base64url. */
export const DESIGN_PREFIX = "ipd1.";

/**
 * The bot's own parts that a design can place, as blocks in the editor: a row holding one
 * button whose custom_id names the block. The bot puts its part there; a part the design
 * doesn't place goes at the end, in this order. `row` is one of a posted message's own rows, as Edit
 * message gives it (role buttons, a ticket's Close and rank menu), in order.
 */
export const SLOTS = {
	answer: "Question's answer",
	ticket: "Close and Claim",
	rank: "Rank menu",
	open: "Open a ticket",
	buttons: "Role buttons",
	row: "inter·punct's buttons",
} as const;
export type SlotName = keyof typeof SLOTS;
/** The custom_id of a bot part's button: this, then the part's name. */
export const SLOT_ID = "ipslot:";
