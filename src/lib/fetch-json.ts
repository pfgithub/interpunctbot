/**
 * GETs a JSON API: fetchJson`https://example.com/x?q=${value}` encodes the interpolated
 * values for a URL. A status other than 2xx throws, with the status in the message.
 */
export async function fetchJson<T>(
	strings: TemplateStringsArray | string | string[],
	...values: string[]
): Promise<T> {
	if (typeof strings === "string") strings = [strings];
	let url = "";
	strings.forEach((str, i) => {
		url += str;
		if (values[i]) url += encodeURIComponent(values[i]);
	});
	const res = await fetch(url);
	if (!res.ok)
		throw new Error(
			`fetchJson: ${res.status} ${res.statusText} for ${url}`,
		);
	return (await res.json()) as T;
}
