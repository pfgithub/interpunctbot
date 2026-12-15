// pictest upload: a button that opens a form with a file upload, and the report on what the
// form gave the bot: the file's flags and signed link, a refresh of the link, and the
// picture posted three ways (its link as given, without the signature, uploaded again).

import type { APIAttachment } from "discord-api-types/v10";
import type { Bot } from "../../app";
import {
	button,
	command,
	defer,
	fileUpload,
	labelled,
	message,
	raw,
	reply,
	route,
	type Feature,
	type Modal,
	type Response,
} from "../../framework";
import { OWNER, ownerDocs } from "./commands";
import { signature, unsigned } from "./links";
import { flagNames } from "./message-pictures";
import { postAndReport, postPicture, refreshLinks } from "./posting";
import type { Watches } from "./watch";

/** the file's name when it's uploaded again: its extension kept, "png" without one */
function reuploadName(filename: string): string {
	return `picture.${(filename.split(".").pop() ?? "png").replace(/[^\w]/g, "") || "png"}`;
}

/** the report on the form's file: what it is, its link refreshed, and posted three ways */
async function reportUpload(
	rest: Bot["rest"],
	watches: Watches,
	channelId: string,
	a: APIAttachment,
): Promise<string[]> {
	const bare = unsigned(a.url) ?? a.url;
	const res = await fetch(a.url);
	const data = res.ok ? new Uint8Array(await res.arrayBuffer()) : undefined;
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
		`• downloading it now: HTTP ${String(res.status)}`,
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
		"I'll post any Message Update on these for 15 minutes. Later, try `pictest refresh` and `pictest link` with the links above.",
	];
}

/** The upload command, and the routes of its button and form. */
export function uploadTest(
	rest: Bot["rest"],
	watches: Watches,
): Required<Pick<Feature, "commands" | "routes">> {
	const uploaded = route({
		prefix: "PICTESTUP",
		requires: OWNER,
		parse: () => ({}),
		handle: (ctx) => {
			const a = ctx.input?.files("file")[0];
			if (!a) return reply("No file came with the form.");
			return defer("public", async () =>
				reply(
					raw(
						(
							await reportUpload(rest, watches, ctx.channelId, a)
						).join("\n"),
					),
				),
			);
		},
	});

	const uploadForm = (): Modal => ({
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
		handle: (): Response => ({ kind: "modal", modal: uploadForm() }),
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
