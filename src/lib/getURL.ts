/**
 * GET a JSON API: getURL`https://example.com/x?q=${value}` encodes the interpolated
 * values for a URL.
 */
export async function getURL(
	strings: TemplateStringsArray | string | string[],
	...values: string[]
): Promise<any> {
	if (typeof strings === "string") strings = [strings];
	let res = "";
	strings.forEach((str, i) => {
		res += str;
		if (values[i]) res += encodeURIComponent(values[i]);
	});
	return await fetch(res).then((v) => v.json());
}
