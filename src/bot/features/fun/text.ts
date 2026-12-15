// tiny and small: your text in superscript or small capital letters.

import { arg, command, escapeNoPings, raw, reply } from "../../framework";
import { fun } from "./requires";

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
		usage: "tiny {Required|text}",
		description: "Rewrite your text in tiny superscript letters.",
		examples: [{ in: "tiny Hello World", out: "ᴴᵉˡˡᵒ ᵂᵒʳˡᵈ" }],
	},
	args: { text: arg.words({ description: "The text to shrink" }) },
	requires: fun,
	run: (_ctx, { text }) => reply(raw(superscript(escapeNoPings(text)))),
});

export const small = command({
	name: "small",
	slash: false,
	docs: {
		path: "/help/fun/small",
		usage: "small {Required|text}",
		description: "Rewrite your text in small capital letters.",
		examples: [{ in: "small Hello World", out: "Hᴇʟʟᴏ Wᴏʀʟᴅ" }],
	},
	args: { text: arg.words({ description: "The text to rewrite" }) },
	requires: fun,
	run: (_ctx, { text }) => reply(raw(smallCaps(escapeNoPings(text)))),
});
