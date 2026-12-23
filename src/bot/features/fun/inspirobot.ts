// inspirobot: a random poster from inspirobot.me.

import { command, funOn, gallery, layout, reply } from "../../framework";

/** How long each request to inspirobot may take. */
const INSPIROBOT_TIMEOUT_MS = 15_000;
/** The largest image it uploads (a generated poster is well under 1 MB). */
const INSPIROBOT_MAX_BYTES = 8 * 1024 * 1024;

/**
 * The poster at `url`, as inspirobot's API gave it. The bot fetches whatever that text
 * says, so only an https URL on inspirobot.me is taken, with no redirects, a timeout and
 * a size limit.
 */
async function inspirobotImage(url: string): Promise<Uint8Array> {
	const parsed = URL.parse(url.trim());
	if (
		parsed?.protocol !== "https:" ||
		!(
			parsed.hostname === "inspirobot.me" ||
			parsed.hostname.endsWith(".inspirobot.me")
		)
	)
		throw new Error("inspirobot: not an inspirobot.me image URL");
	const image = await fetch(parsed, {
		redirect: "error",
		signal: AbortSignal.timeout(INSPIROBOT_TIMEOUT_MS),
	});
	if (!image.ok) throw new Error(`inspirobot image: HTTP ${image.status}`);
	if (Number(image.headers.get("content-length") ?? 0) > INSPIROBOT_MAX_BYTES)
		throw new Error("inspirobot image: too large");
	const chunks: Uint8Array[] = [];
	let size = 0;
	// fetch's body yields Uint8Array chunks (Fetch standard); Node's types say `any`
	const reader: ReadableStreamDefaultReader<Uint8Array> | undefined =
		image.body?.getReader();
	while (reader) {
		const { done, value } = await reader.read();
		if (done) break;
		size += value.byteLength;
		if (size > INSPIROBOT_MAX_BYTES) {
			await reader.cancel();
			throw new Error("inspirobot image: too large");
		}
		chunks.push(value);
	}
	return new Uint8Array(Buffer.concat(chunks));
}

export const inspirobot = command({
	name: "inspirobot",
	slash: false,
	text: { aliases: ["inspireme"] },
	docs: {
		path: "/help/inspirobot",
		description: (t) => t.fun.inspirobot.description,
		extendedDescription: (t) => t.fun.inspirobot.extendedDescription,
		examples: (t) => t.fun.inspirobot.examples,
	},
	args: {},
	requires: funOn,
	async run(ctx) {
		const api = await fetch("https://inspirobot.me/api?generate=true", {
			signal: AbortSignal.timeout(INSPIROBOT_TIMEOUT_MS),
		});
		if (!api.ok) throw new Error(`inspirobot: HTTP ${api.status}`);
		const url = await api.text();
		const poster = ctx.t.fun.inspirobot.poster;
		return reply(
			layout(
				[
					gallery([
						{
							url: "attachment://inspiration.png",
							description: poster,
						},
					]),
				],
				{
					files: [
						{
							name: "inspiration.png",
							data: await inspirobotImage(url),
							contentType: "image/png",
							description: poster,
						},
					],
				},
			),
		);
	},
});
