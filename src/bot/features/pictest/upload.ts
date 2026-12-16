// pictest upload: a button that opens a form with a file upload, and the report on what the
// form gave the bot: the file's flags and signed link, a refresh of the link, and the
// picture posted three ways (its link as given, without the signature, uploaded again).

import type { APIAttachment } from "discord-api-types/v10";
import type { DiscordRest } from "../../../transport/discord-rest";
import { asError } from "../../../lib/as-error";
import { fetchBytes } from "../../../lib/fetch-bytes";
import {
	button,
	callOf,
	command,
	defer,
	fileUpload,
	labelled,
	message,
	modal,
	openModal,
	raw,
	reply,
	route,
	type Command,
	type Feature,
} from "../../framework";
import { OWNER, ownerDocs } from "./commands";
import { signature, unsigned } from "./links";
import { flagNames } from "./message-pictures";
import { postAndReport, postPicture, refreshLinks } from "./posting";
import { WATCH_FOR, type Watches } from "./watch";

/** the file's name when it's uploaded again: its extension kept, "png" without one */
function reuploadName(filename: string): string {
	return `picture.${(filename.split(".").pop() ?? "png").replace(/[^\w]/g, "") || "png"}`;
}

/** Discord's upload limit (25 MiB): a bigger file couldn't be uploaded again. */
const MAX_FILE_BYTES = 25 * 1024 * 1024;

/** the file's bytes, and how the download went */
async function download(
	url: string,
): Promise<{ data?: Uint8Array; report: string }> {
	try {
		const got = await fetchBytes(url, {
			maxBytes: MAX_FILE_BYTES,
			timeoutMs: 30_000,
		});
		return got === "too large"
			? { report: "over 25 MB, not uploaded again" }
			: { data: got, report: `${String(got.length)} bytes` };
	} catch (e) {
		return { report: `failed (${asError(e).message})` };
	}
}

/** the report on the form's file: what it is, its link refreshed, and posted three ways */
async function reportUpload(
	rest: DiscordRest,
	watches: Watches,
	channelId: string,
	a: APIAttachment,
	tryLater: string,
): Promise<string[]> {
	const bare = unsigned(a.url) ?? a.url;
	const { data, report } = await download(a.url);
	const name = reuploadName(a.filename);
	const post =
		(
			label: string,
			url: string,
			file?: { name: string; data: Uint8Array },
		) =>
		() =>
			postPicture(rest, channelId, label, url, file);
	return [
		"**What the form gave me**",
		`• \`${a.filename}\` (${a.content_type ?? "no type"}, ${String(a.size)} bytes): ${flagNames(a.flags)}${a.ephemeral ? ", ephemeral" : ""}`,
		`• link <${a.url}>: ${signature(a.url)}`,
		`• downloading it now: ${report}`,
		"**Refreshing the form's link**",
		...(await refreshLinks(rest, [a.url])),
		...(await postAndReport(rest, watches, channelId, [
			post("Form link, as given", a.url),
			post("Form link without ex/is/hm", bare),
			...(data
				? [
						post(
							"Sent in the message (uploaded again, kept in memory only)",
							`attachment://${name}`,
							{ name, data },
						),
					]
				: []),
		])),
		`I'll post any Message Update on these for ${WATCH_FOR}. ${tryLater}`,
	];
}

/** The upload command, and the routes of its button and form. Its report names `link` and `refresh`. */
export function uploadTest(
	rest: DiscordRest,
	watches: Watches,
	{ link, refresh }: { link: Command; refresh: Command },
): Required<Pick<Feature, "commands" | "routes">> {
	const uploaded = route({
		prefix: "PICTESTUP",
		requires: OWNER,
		parse: () => ({}),
		handle: (ctx) => {
			const a = ctx.input?.files("file")[0];
			if (!a) return reply("No file came with the form.");
			return defer("public", async () => {
				const tryLater = `Later, try ${(await callOf(ctx, refresh)).markdown} and ${(await callOf(ctx, link)).markdown} with the links above.`;
				const lines = await reportUpload(
					rest,
					watches,
					ctx.channelId,
					a,
					tryLater,
				);
				return reply(raw(lines.join("\n")));
			});
		},
	});

	const uploadForm = modal({
		title: "Picture test",
		keepDraft: false,
		customId: uploaded.id(),
		items: [
			labelled({
				label: "Picture",
				description: "Any picture. It's only used for this test.",
				key: "file",
				input: fileUpload({ fileTypes: ["image"] }),
			}),
		],
	});

	const uploadButton = route({
		prefix: "PICTESTFORM",
		requires: OWNER,
		parse: () => ({}),
		handle: () => openModal(uploadForm),
	});

	const upload = command({
		name: "pictest upload",
		docs: ownerDocs(
			"pictest upload",
			"A button that opens a form with a file upload; what the bot gets, and three ways of posting it.",
		),
		args: {},
		requires: OWNER,
		run: () =>
			reply(
				message("Press to upload a picture for the test.", [
					[
						button({
							label: "Upload a picture",
							customId: uploadButton.id(),
						}),
					],
				]),
			),
	});

	return { commands: [upload], routes: [uploadButton, uploaded] };
}
