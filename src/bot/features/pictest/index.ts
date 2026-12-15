// Test-only commands for pictures in messages: what Discord does with a picture's web
// address in a components v2 message, signed attachment links (ex/is/hm), refreshing them,
// a modal's file upload, and the content scanning attachment flags. For trying things out
// with a testing bot, never for users: registered only when INTERPUNCT_PICTURE_TESTS=1
// (src/bot/features/list.ts; the edge then also allows POST /attachments/refresh-urls),
// and only the bot's owners (config.json "owners") can run them.
//
// They talk to Discord directly (the bot's REST client and gateway events, which the bot
// passes in: src/bot/app.ts) so that what they show is exactly what Discord sent back.

import {
	AttachmentFlags,
	ComponentType,
	GatewayDispatchEvents,
	MessageFlags,
	UnfurledMediaItemContentScanMetadataFlags as ScanFlags,
	type APIAttachment,
} from "discord-api-types/v10";
import { sleep } from "../../../lib/sleep";
import { logger } from "../../../observability/log";
import type { Bot } from "../../app";
import {
	arg,
	button,
	command,
	defer,
	fileUpload,
	labelled,
	message,
	raw,
	reply,
	route,
	slashGroup,
	type Feature,
	type Modal,
	type Response,
} from "../../framework";

const log = logger("picture tests");

const OWNER = { runner: ["bot_owner"] } as const;
/** how long a message or channel is watched for updates */
const WATCH_MS = 15 * 60_000;

/** `name`: the command's name, which its path is made from */
const docs = (name: string, description: string) => ({
	path: "/help/owner/" + name.split(" ").slice(0, 2).join("-"),
	description,
	examples: [],
	hidden: true as const,
});

/** The picture tests, on the bot's own REST client and gateway events. */
export function pictureTests(core: Bot["core"], rest: Bot["rest"]): Feature {
	// --- Discord, directly ---

	/** a report in the channel: plain text, no pings, no link previews (links in <>) */
	async function say(channelId: string, text: string): Promise<void> {
		for (const part of chunks(text, 1900))
			await rest.call("POST /channels/:channel/messages", {
				params: { channel: channelId },
				body: { content: part, allowed_mentions: { parse: [] } },
			});
	}

	function chunks(text: string, size: number): string[] {
		const out: string[] = [];
		let cur = "";
		for (const line of text.split("\n")) {
			if (cur && cur.length + line.length + 1 > size) {
				out.push(cur);
				cur = "";
			}
			cur = cur ? cur + "\n" + line : line;
		}
		if (cur) out.push(cur);
		return out;
	}

	// --- links ---

	/** the link without Discord's signature (ex, is, hm); undefined if it isn't a web address */
	function unsigned(url: string): string | undefined {
		try {
			const u = new URL(url);
			for (const k of ["ex", "is", "hm"]) u.searchParams.delete(k);
			return u.toString();
		} catch {
			return undefined;
		}
	}

	/** "signed until …" / "expired …" / "not signed", from the link's ex (hex seconds) */
	function signature(url: string): string {
		let ex: string | null;
		try {
			ex = new URL(url).searchParams.get("ex");
		} catch {
			return "not a web address";
		}
		if (!ex) return "not signed (no ex/is/hm)";
		const at = parseInt(ex, 16) * 1000;
		if (!Number.isFinite(at)) return "signed, unreadable expiry";
		const when = `<t:${Math.floor(at / 1000)}:f> (<t:${Math.floor(at / 1000)}:R>)`;
		return at < Date.now() ? `EXPIRED ${when}` : `signed until ${when}`;
	}

	// --- what a message holds ---

	/** attachment flags; the content scan's in capitals */
	const FLAG_NAMES: [number, string][] = [
		[AttachmentFlags.IsClip, "clip"],
		[AttachmentFlags.IsThumbnail, "thumbnail"],
		// IsRemix, deprecated in discord-api-types: old files still carry it
		[4, "remix"],
		[AttachmentFlags.IsSpoiler, "spoiler"],
		[AttachmentFlags.ContainsExplicitContent, "EXPLICIT"],
		[AttachmentFlags.IsAnimated, "animated"],
		[AttachmentFlags.ContainsGoreContent, "GORE"],
		[AttachmentFlags.ContainsSelfHarmContent, "SELF-HARM"],
	];
	/** content_scan_metadata flags (pictures by link) */
	const SCAN_NAMES: [number, string][] = [
		[ScanFlags.IsExplicitContent, "EXPLICIT"],
		[ScanFlags.IsGoreContent, "GORE"],
		[ScanFlags.IsSelfHarmContent, "SELF-HARM"],
	];
	function flagNames(flags: number | undefined): string {
		if (flags === undefined) return "flags missing";
		if (flags === 0) return "flags 0 (none)";
		const names = FLAG_NAMES.filter(([bit]) => flags & bit).map(
			([, n]) => n,
		);
		return `flags ${flags} (${names.join(", ")})`;
	}

	const LOADING = ["unknown", "loading", "loaded", "NOT FOUND"];

	/** a picture's content_scan_metadata (pictures by link) */
	function scanNames(scan: unknown): string {
		const f =
			scan && typeof scan === "object" && "flags" in scan
				? scan.flags
				: undefined;
		if (typeof f !== "number") return ", no scan result";
		if (f === 0) return ", scanned: fine";
		return `, scanned: ${SCAN_NAMES.filter(([bit]) => f & bit)
			.map(([, n]) => n)
			.join(", ")}`;
	}

	/** every media item in a components v2 message (galleries, thumbnails, files) */
	function mediaItems(components: unknown): Record<string, unknown>[] {
		const out: Record<string, unknown>[] = [];
		const walk = (v: unknown): void => {
			if (Array.isArray(v)) return v.forEach(walk);
			if (!v || typeof v !== "object") return;
			const o = v as Record<string, unknown>;
			if (o.media && typeof o.media === "object")
				out.push(o.media as Record<string, unknown>);
			if (o.file && typeof o.file === "object")
				out.push(o.file as Record<string, unknown>);
			walk(o.components);
			walk(o.items);
			walk(o.accessory);
		};
		walk(components);
		return out;
	}

	function describe(m: {
		attachments?: APIAttachment[];
		components?: unknown;
	}): string[] {
		const lines: string[] = [];
		for (const a of m.attachments ?? [])
			lines.push(
				`• attachment \`${a.filename}\`: ${flagNames(a.flags)}${a.ephemeral ? ", ephemeral" : ""}, ${signature(a.url)}`,
			);
		for (const media of mediaItems(m.components)) {
			const state =
				typeof media.loading_state === "number"
					? (LOADING[media.loading_state] ??
						String(media.loading_state))
					: "no loading state";
			const size =
				typeof media.width === "number"
					? `, ${String(media.width)}×${String(media.height)}`
					: "";
			const flags = scanNames(media.content_scan_metadata);
			lines.push(
				`• picture <${String(media.url)}>: ${state}${size}${flags}, proxy ${media.proxy_url ? "yes" : "no"}`,
			);
		}
		if (!lines.length) lines.push("• no attachments or pictures");
		return lines;
	}

	// --- watching for Message Update events ---

	type Watch = {
		reportTo: string;
		label: string;
		until: number;
		last: string;
	};
	const watchedMessages = new Map<string, Watch>();
	const watchedChannels = new Map<string, number>();
	/** a report that couldn't be posted is only logged: the test goes on */
	const report = (channelId: string, text: string) =>
		void say(channelId, text).catch((e: unknown) =>
			log.warn("report failed", { err: e }),
		);

	// Message Create and Update, for watched channels and messages
	core.on(GatewayDispatchEvents.MessageCreate, ({ data }) => {
		const until = watchedChannels.get(data.channel_id);
		if (!until || until < Date.now() || !data.attachments.length) return;
		const label = `message ${data.id} from <@${data.author.id}>`;
		const now = describe(data).join("\n");
		watchMessage(data.id, data.channel_id, label, now);
		report(
			data.channel_id,
			`🔎 **${label}, when it was sent** (Message Create)\n${now}`,
		);
	});
	core.on(GatewayDispatchEvents.MessageUpdate, ({ data }) => {
		const w = watchedMessages.get(data.id);
		if (!w) return;
		if (w.until < Date.now()) {
			watchedMessages.delete(data.id);
			return;
		}
		const m = data as {
			attachments?: APIAttachment[];
			components?: unknown;
		};
		const now = describe(m).join("\n");
		const changed = now === w.last ? "nothing I show changed" : "changed";
		w.last = now;
		report(
			w.reportTo,
			`🔁 **${w.label}: Message Update** (${changed}, <t:${Math.floor(Date.now() / 1000)}:T>)\n${now}`,
		);
	});

	function watchMessage(
		messageId: string,
		reportTo: string,
		label: string,
		now: string,
	): void {
		watchedMessages.set(messageId, {
			reportTo,
			label,
			until: Date.now() + WATCH_MS,
			last: now,
		});
	}

	// --- sending a picture ---

	/** a posted picture's message, or why Discord refused it */
	type Sent = { label: string } & ({ id: string } | { error: string });

	/** a components v2 message: a line of text and a gallery of one picture */
	async function postPicture(
		channelId: string,
		label: string,
		url: string,
		file?: { name: string; data: Uint8Array },
	): Promise<Sent> {
		try {
			const sent = await rest.call("POST /channels/:channel/messages", {
				params: { channel: channelId },
				body: {
					flags: MessageFlags.IsComponentsV2,
					allowed_mentions: { parse: [] },
					components: [
						{
							type: ComponentType.TextDisplay,
							content: `**${label}**`,
						},
						{
							type: ComponentType.MediaGallery,
							items: [{ media: { url } }],
						},
					],
				},
				files: file
					? [{ name: file.name, data: file.data }]
					: undefined,
			});
			return { id: sent.id, label };
		} catch (e) {
			return { label, error: e instanceof Error ? e.message : String(e) };
		}
	}

	/** posts each, waits for Discord to load the pictures, then shows what each holds */
	async function postAndReport(
		channelId: string,
		posts: (() => Promise<Sent>)[],
	): Promise<string[]> {
		const sent: Sent[] = [];
		for (const p of posts) sent.push(await p());
		await sleep(4000);
		const lines: string[] = [];
		for (const s of sent) {
			if ("error" in s) {
				lines.push(`**${s.label}**: Discord refused it: ${s.error}`);
				continue;
			}
			const m = await rest.call(
				"GET /channels/:channel/messages/:message",
				{
					params: { channel: channelId, message: s.id },
				},
			);
			const now = describe(m);
			lines.push(
				`**${s.label}** (message ${s.id}), 4 seconds later:`,
				...now,
			);
			watchMessage(s.id, channelId, s.label, now.join("\n"));
		}
		return lines;
	}

	async function refresh(urls: string[]): Promise<string[]> {
		try {
			const res = await rest.call("POST /attachments/refresh-urls", {
				body: { attachment_urls: urls },
			});
			const got = res.refreshed_urls ?? [];
			if (!got.length) return ["• Discord refreshed none of them"];
			return got.map(
				(r) =>
					`• <${r.original}>\n  → <${r.refreshed}> (${signature(r.refreshed)})`,
			);
		} catch (e) {
			return [
				`• refresh refused: ${e instanceof Error ? e.message : String(e)}`,
			];
		}
	}

	// --- commands ---

	const link = command({
		name: "pictest link",
		docs: docs(
			"pictest link",
			"Posts a picture by its web address, as given and without Discord's signature, and shows what Discord made of each.",
		),
		args: { url: arg.words({ description: "a picture's web address" }) },
		requires: OWNER,
		run: (ctx, { url }) => {
			const bare = unsigned(url.replace(/^<|>$/g, ""));
			if (!bare) return reply("That isn't a web address.");
			const given = url.replace(/^<|>$/g, "");
			return defer("public", async () => {
				const posts = [
					() => postPicture(ctx.channelId, "As given", given),
					...(bare !== given
						? [
								() =>
									postPicture(
										ctx.channelId,
										"Without ex/is/hm",
										bare,
									),
							]
						: []),
				];
				const lines = [
					`The link: ${signature(given)}`,
					...(await postAndReport(ctx.channelId, posts)),
					"I'll post any Message Update on these for 15 minutes.",
				];
				return reply(raw(lines.join("\n")));
			});
		},
	});

	const refreshCommand = command({
		name: "pictest refresh",
		docs: docs(
			"pictest refresh",
			"Asks Discord for fresh signed links (POST /attachments/refresh-urls), for the link as given and without its signature.",
		),
		args: { url: arg.words({ description: "an attachment link" }) },
		requires: OWNER,
		run: (_ctx, { url }) => {
			const given = url.replace(/^<|>$/g, "");
			const bare = unsigned(given);
			if (!bare) return reply("That isn't a web address.");
			return defer("public", async () =>
				reply(
					raw(
						[
							`The link: ${signature(given)}`,
							"As given:",
							...(await refresh([given])),
							...(bare !== given
								? [
										"Without ex/is/hm:",
										...(await refresh([bare])),
									]
								: []),
						].join("\n"),
					),
				),
			);
		},
	});

	const uploaded = route({
		prefix: "PICTESTUP",
		requires: OWNER,
		parse: () => ({}),
		handle: (ctx) => {
			const files = ctx.input?.files("file") ?? [];
			const a = files[0];
			if (!a) return reply("No file came with the form.");
			return defer("public", async () => {
				const bare = unsigned(a.url) ?? a.url;
				const res = await fetch(a.url);
				const data = res.ok
					? new Uint8Array(await res.arrayBuffer())
					: undefined;
				const name = `picture.${(a.filename.split(".").pop() ?? "png").replace(/[^\w]/g, "") || "png"}`;
				const lines = [
					"**What the form gave me**",
					`• \`${a.filename}\` (${a.content_type ?? "no type"}, ${String(a.size)} bytes): ${flagNames(a.flags)}${a.ephemeral ? ", ephemeral" : ""}`,
					`• link <${a.url}>: ${signature(a.url)}`,
					`• downloading it now: HTTP ${String(res.status)}`,
					"**Refreshing the form's link**",
					...(await refresh([a.url])),
					...(await postAndReport(ctx.channelId, [
						() =>
							postPicture(
								ctx.channelId,
								"Form link, as given",
								a.url,
							),
						() =>
							postPicture(
								ctx.channelId,
								"Form link without ex/is/hm",
								bare,
							),
						...(data
							? [
									() =>
										postPicture(
											ctx.channelId,
											"Sent in the message (uploaded again, kept in memory only)",
											`attachment://${name}`,
											{ name, data },
										),
								]
							: []),
					])),
					"I'll post any Message Update on these for 15 minutes. Later, try `pictest refresh` and `pictest link` with the links above.",
				];
				return reply(raw(lines.join("\n")));
			});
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
		docs: docs(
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

	const flags = command({
		name: "pictest flags",
		docs: {
			...docs(
				"pictest flags",
				"Shows a message's attachment flags and pictures now, then any Message Update on it for 15 minutes.",
			),
			args: { link: "message link" },
		},
		args: { link: arg.words({ description: "a message link" }) },
		requires: OWNER,
		run: (ctx, { link: text }) => {
			const ids = text.match(/\d{5,}/g) ?? [];
			const messageId = ids[ids.length - 1];
			const channelId =
				ids.length >= 2 ? ids[ids.length - 2] : ctx.channelId;
			if (!messageId || !channelId)
				return reply("Give me a message link.");
			return defer("public", async () => {
				const m = await rest.call(
					"GET /channels/:channel/messages/:message",
					{ params: { channel: channelId, message: messageId } },
				);
				const now = describe(m);
				watchMessage(
					messageId,
					ctx.channelId,
					`message ${messageId}`,
					now.join("\n"),
				);
				return reply(
					raw(
						[
							`**message ${messageId} now**`,
							...now,
							"I'll post any Message Update on it for 15 minutes.",
						].join("\n"),
					),
				);
			});
		},
	});

	const watch = command({
		name: "pictest watch",
		docs: docs(
			"pictest watch",
			"For 15 minutes, shows the attachment flags of every message sent here with a file, when it's sent and at every Message Update.",
		),
		args: {},
		requires: OWNER,
		run: (ctx) => {
			watchedChannels.set(ctx.channelId, ctx.now() + WATCH_MS);
			return reply(
				"Watching this channel for 15 minutes: send a message with a picture.",
			);
		},
	});

	return {
		name: "pictest",
		commands: [link, refreshCommand, upload, flags, watch],
		slashGroups: [
			slashGroup("pictest", "Picture tests (testing bot only)"),
		],
		routes: [uploadButton, uploaded],
	};
}
