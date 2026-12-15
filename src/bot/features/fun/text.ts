// tiny and small: your text in superscript or small capital letters.

import {
	arg,
	command,
	escapeNoPings,
	raw,
	reply,
	type Requires,
} from "../../framework";

const fun: Requires = { fun: true };

function initMapping(fromstr: string, tostr: string): (str: string) => string {
	const from = [...fromstr];
	const to = [...tostr];
	if (from.length !== to.length)
		throw new Error("different mapping lengths.");

	const res: { [key: string]: string } = {};
	from.forEach((q, i) => {
		res[q] = to[i]!; // from and to have the same length, checked above
	});

	// eslint-disable-next-line local/no-proto-key-lookup -- single characters can't name an Object.prototype member
	return (str: string) => [...str].map((c) => res[c] || c).join("");
}

const superscript = initMapping(
	"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.-",
	"ᵃᵇᶜᵈᵉᶠᵍʰᶦʲᵏˡᵐⁿᵒᵖᵠʳˢᵗᵘᵛʷˣʸᶻᴬᴮᶜᴰᴱᶠᴳᴴᴵᴶᴷᴸᴹᴺᴼᴾᵠᴿˢᵀᵁⱽᵂˣʸᶻ⁰¹²³⁴⁵⁶⁷⁸⁹·¯",
);
const smallcaps = initMapping(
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
	run: (_ctx, { text }) => reply(raw(smallcaps(escapeNoPings(text)))),
});
