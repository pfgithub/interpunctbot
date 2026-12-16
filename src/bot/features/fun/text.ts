// tiny and small: your text in superscript or small capital letters.

import {
	arg,
	command,
	escapeNoPings,
	reply,
	userMarkdown,
	funOn,
} from "../../framework";

/** Rewrites each letter of `from` as the letter at the same place in `to`. */
function letterMap(from: string, to: string): (text: string) => string {
	const a = [...from];
	const b = [...to];
	if (a.length !== b.length) throw new Error("letterMap: different lengths");
	const map = new Map(a.map((c, i) => [c, b[i]!])); // same length, checked above
	return (text) => [...text].map((c) => map.get(c) ?? c).join("");
}

const superscript = letterMap(
	"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.-",
	"ᵃᵇᶜᵈᵉᶠᵍʰᶦʲᵏˡᵐⁿᵒᵖᵠʳˢᵗᵘᵛʷˣʸᶻᴬᴮᶜᴰᴱᶠᴳᴴᴵᴶᴷᴸᴹᴺᴼᴾᵠᴿˢᵀᵁⱽᵂˣʸᶻ⁰¹²³⁴⁵⁶⁷⁸⁹·¯",
);
const smallCaps = letterMap(
	"abcdefghijklmnopqrstuvwxyz",
	"ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀsᴛᴜᴠᴡxʏᴢ",
);

export const tiny = command({
	name: "tiny",
	slash: false,
	docs: {
		path: "/help/fun/tiny",
		description: (t) => t.fun.tiny.description,
		examples: (t) => t.fun.tiny.examples,
	},
	args: { text: arg.words({ description: (t) => t.fun.tiny.text }) },
	requires: funOn,
	// the member's text, escaped so it pings nobody, then rewritten
	run: (_ctx, { text }) =>
		reply(userMarkdown(superscript(escapeNoPings(text)))),
});

export const small = command({
	name: "small",
	slash: false,
	docs: {
		path: "/help/fun/small",
		description: (t) => t.fun.small.description,
		examples: (t) => t.fun.small.examples,
	},
	args: { text: arg.words({ description: (t) => t.fun.small.text }) },
	requires: funOn,
	// the member's text, escaped so it pings nobody, then rewritten
	run: (_ctx, { text }) =>
		reply(userMarkdown(smallCaps(escapeNoPings(text)))),
});
