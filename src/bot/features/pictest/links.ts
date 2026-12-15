// Discord's signed attachment links: the ex (expiry), is (issued) and hm (signature)
// parameters on a CDN link.

/** the link without Discord's signature (ex, is, hm); undefined if it isn't a web address */
export function unsigned(url: string): string | undefined {
	try {
		const u = new URL(url);
		for (const k of ["ex", "is", "hm"]) u.searchParams.delete(k);
		return u.toString();
	} catch {
		return undefined;
	}
}

/** "signed until …" / "expired …" / "not signed", from the link's ex (hex seconds) */
export function signature(url: string): string {
	let ex: string | null;
	try {
		ex = new URL(url).searchParams.get("ex");
	} catch {
		return "not a web address";
	}
	if (!ex) return "not signed (no ex/is/hm)";
	const atSeconds = parseInt(ex, 16);
	if (!Number.isFinite(atSeconds)) return "signed, unreadable expiry";
	const when = `<t:${atSeconds}:f> (<t:${atSeconds}:R>)`;
	return atSeconds * 1000 < Date.now()
		? `EXPIRED ${when}`
		: `signed until ${when}`;
}

/** a link as typed, without the <> that turn off its preview */
export function linkAsTyped(text: string): string {
	return text.replace(/^<|>$/g, "");
}
