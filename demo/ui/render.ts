// What the demo UI draws: messages (content, embeds, attachments, polls, reactions),
// components (buttons, selects, components v2 layouts) and modals, as HTML strings.
// Interactive parts carry data-act attributes that app.ts handles. Plain functions
// (tests/unit/demo/render.test.ts).

import {
	allComponents,
	buttonText,
	COMPONENT,
	FLAG,
	nameOf,
	type Component,
	type Embed,
	type Names,
	type Poll,
	type ViewMessage,
} from "../flow/view.ts";
import {
	emojiUrl,
	escapeHtml,
	isJumbo,
	renderMarkdown,
	type MdContext,
} from "./markdown.ts";

export type RenderContext = MdContext & {
	/** the viewing user's id */
	me: string;
	/** for the editor (demo/ui/editor/page.ts): each part carries its path in the JSON */
	edit?: boolean;
};

/** A part the editor can select and drag: its first element gets `data-path`, where it is in
 * the message or modal's JSON. */
function part(html: string, path: string, ctx: RenderContext): string {
	return ctx.edit
		? html.replace(/^<(\w+)/, `<$1 data-path="${escapeHtml(path)}"`)
		: html;
}

/** A list the editor can drop parts in: its path in the JSON. */
function dropList(path: string, ctx: RenderContext): string {
	return ctx.edit ? ` data-list="${escapeHtml(path)}"` : "";
}

/** Entities a modal's selects offer (names; the step sends names). */
export type Entities = {
	users: string[];
	roles: string[];
	channels: string[];
	/** an entity select's default values (ids) by their names */
	names?: Record<string, string>;
};

const BUTTON_STYLES: Record<number, string> = {
	1: "primary",
	2: "secondary",
	3: "success",
	4: "danger",
	5: "link",
	6: "premium",
};

/** A colour for a user's avatar, from their name (ids of the demo's users are too alike). */
export function avatarColor(name: string): string {
	let h = 7;
	for (const c of name) h = (h * 131 + c.charCodeAt(0)) % 360;
	return `hsl(${h} 55% 45%)`;
}

function emoji(e: Component["emoji"]): string {
	if (!e) return "";
	if (e.id)
		return `<img class="emoji" src="${emojiUrl(e.id, e.animated, e.name ?? "")}" alt=":${escapeHtml(e.name ?? "")}:">`;
	return escapeHtml(e.name ?? "");
}

function color(n: number | null | undefined): string {
	return n == null ? "var(--border)" : `#${n.toString(16).padStart(6, "0")}`;
}

/** The position of each button in the message (1-based), as the flow's `click: n` counts. */
function buttonIndexes(m: ViewMessage): Map<Component, number> {
	const map = new Map<Component, number>();
	allComponents(m.components)
		.filter((c) => c.type === COMPONENT.BUTTON)
		.forEach((b, i) => map.set(b, i + 1));
	return map;
}

function renderButton(
	b: Component,
	m: ViewMessage,
	index: Map<Component, number>,
): string {
	const style = BUTTON_STYLES[b.style ?? 2] ?? "secondary";
	const inner = `${emoji(b.emoji)}${b.label ? `<span>${escapeHtml(b.label)}</span>` : ""}`;
	if (b.url)
		return `<a class="btn btn-link${b.disabled ? " disabled" : ""}" href="${escapeHtml(b.url)}" target="_blank" rel="noreferrer"${b.disabled ? ' aria-disabled="true" tabindex="-1"' : ""}>${inner}<span class="ext">↗</span></a>`;
	return `<button class="btn btn-${style}" data-act="click" data-msg="${m.id}" data-index="${index.get(b) ?? 0}"${b.disabled ? " disabled" : ""}>${inner}</button>`;
}

function selectSummary(s: Component, names: Names): string {
	const defaults = [
		...(s.options ?? []).filter((o) => o.default).map((o) => o.label),
		...(s.default_values ?? []).map((d) => {
			const n = Object.hasOwn(names, d.id) ? names[d.id] : undefined;
			return n ? (n.kind === "channel" ? "#" : "@") + n.name : d.id;
		}),
	];
	return defaults.length
		? escapeHtml(defaults.join(", "))
		: `<span class="placeholder">${escapeHtml(s.placeholder ?? "Make a selection")}</span>`;
}

const SELECT_KINDS: Record<number, string> = {
	3: "string",
	5: "user",
	6: "role",
	7: "mentionable",
	8: "channel",
};

function renderSelect(s: Component, m: ViewMessage, names: Names): string {
	return `<button class="select" data-act="open-select" data-msg="${m.id}" data-custom-id="${escapeHtml(s.custom_id ?? "")}" data-kind="${SELECT_KINDS[s.type] ?? "string"}"${s.disabled ? " disabled" : ""}><span>${selectSummary(s, names)}</span><span class="chevron">▾</span></button>`;
}

/**
 * A file's link from Discord without its signature (as the bot keeps a design's pictures)
 * shows in Discord but not in a browser.
 */
function unsignedDiscordFile(url: string): boolean {
	return (
		/^https:\/\/(cdn\.discordapp\.com|media\.discordapp\.net)\/(ephemeral-)?attachments\//.test(
			url,
		) && !/[?&]ex=/.test(url)
	);
}

function media(url: string, cls: string, alt = ""): string {
	const shown = unsignedDiscordFile(url)
		? "A picture posted in Discord: it shows there, not here"
		: alt;
	return `<img class="${cls}" src="${escapeHtml(url)}" alt="${escapeHtml(shown)}" title="${escapeHtml(shown)}" loading="lazy" onerror="this.classList.add('broken')">`;
}

/**
 * A media gallery in Discord's mosaic: rows of 1, 2 or 3 (3: square), except 3 items (a
 * large one beside two stacked) and 4 (two by two).
 */
function gallery(items: NonNullable<Component["items"]>): string {
	const item = (i: (typeof items)[number]) =>
		`<div class="gallery-item">${spoiler(media(i.media.url, "gallery-img", i.description), i.spoiler)}</div>`;
	const n = items.length;
	if (n === 3)
		return `<div class="gallery n3">${item(items[0]!)}<div class="gallery-duo">${items.slice(1).map(item).join("")}</div></div>`;
	if (n <= 2 || n === 4)
		return `<div class="gallery n${n}">${items.map(item).join("")}</div>`;
	// 5: 2+3, 6: 3+3, 7: 1+3+3, 8: 2+3+3, 9: 3+3+3, 10: 1+3+3+3
	const first = n % 3 === 0 ? 3 : n % 3;
	const rows = [items.slice(0, first)];
	for (let i = first; i < n; i += 3) rows.push(items.slice(i, i + 3));
	return `<div class="gallery">${rows.map((r) => `<div class="gallery-row r${r.length}">${r.map(item).join("")}</div>`).join("")}</div>`;
}

/** Discord's file icon (a document), for file cards. */
const FILE_ICON =
	'<svg class="file-icon" width="30" height="40" viewBox="0 0 72 96" aria-hidden="true"><path d="m72 29.3v60.3c0 2.24 0 3.36-.44 4.22-.38.74-1 1.36-1.74 1.74-.86.44-1.98.44-4.22.44h-59.2c-2.24 0-3.36 0-4.22-.44-.74-.38-1.36-1-1.74-1.74-.44-.86-.44-1.98-.44-4.22v-83.2c0-2.24 0-3.36.44-4.22.38-.74 1-1.36 1.74-1.74.86-.44 1.98-.44 4.22-.44h36.3c1.96 0 2.94 0 3.86.22.5.12.98.28 1.44.5v16.88c0 2.24 0 3.36.44 4.22.38.74 1 1.36 1.74 1.74.86.44 1.98.44 4.22.44h16.88c.22.46.38.94.5 1.44.22.92.22 1.9.22 3.86z" fill="#d3d6fd"/><path d="m68.26 20.26c1.38 1.38 2.06 2.06 2.56 2.88.18.28.32.56.46.86h-16.88c-2.24 0-3.36 0-4.22-.44-.74-.38-1.36-1-1.74-1.74-.44-.86-.44-1.98-.44-4.22v-16.880029c.3.14.58.28.86.459999.82.5 1.5 1.18 2.88 2.56z" fill="#939bf9"/><path clip-rule="evenodd" d="m56 40h-16v4h16zm0 12h-16v4h16zm-40 12h40v4h-40zm40 12h-40v4h40zm-30-20h-4v-12h-6v-4h16v4h-6z" fill="#5865f2" fill-rule="evenodd"/></svg>';

function fileCard(name: string, size?: number): string {
	return `<div class="file">${FILE_ICON}<div class="file-inner"><div class="file-name">${escapeHtml(name)}</div>${size === undefined ? "" : `<div class="file-size">${size} bytes</div>`}</div></div>`;
}

/** Hidden behind Discord's spoiler cover until clicked (`hide` false: as is). */
function spoiler(html: string, hide: boolean | undefined): string {
	return hide
		? `<div class="spoiler-box" data-act="spoiler"><div class="spoiler-inner">${html}</div><span class="spoiler-warning">Spoiler</span></div>`
		: html;
}

/** One part on its own, as the editor's canvas draws it (demo/ui/editor/canvas.tsx lays the
 * parts out itself): a button, a select, a text, a separator, a file or a thumbnail. */
export function renderLeaf(
	c: Component,
	m: ViewMessage,
	ctx: RenderContext,
): string {
	switch (c.type) {
		case COMPONENT.BUTTON:
			return renderButton(c, m, new Map());
		case COMPONENT.STRING_SELECT:
		case COMPONENT.USER_SELECT:
		case COMPONENT.ROLE_SELECT:
		case COMPONENT.MENTIONABLE_SELECT:
		case COMPONENT.CHANNEL_SELECT:
			return renderSelect(c, m, ctx.names);
		case COMPONENT.TEXT_DISPLAY:
			return `<div class="text-display">${renderMarkdown(c.content ?? "", ctx)}</div>`;
		case COMPONENT.SEPARATOR:
			return `<div class="separator${c.divider === false ? "" : " divider"}${c.spacing === 2 ? " large" : ""}"></div>`;
		case COMPONENT.FILE:
			return spoiler(
				fileCard((c.file?.url ?? "").replace(/^attachment:\/\//, "")),
				c.spoiler,
			);
		case COMPONENT.THUMBNAIL:
			return media(c.media?.url ?? "", "thumbnail", c.description);
		default:
			return `<div class="unknown">component type ${c.type}</div>`;
	}
}

/** One image of a media gallery, filling the box the canvas gives it. */
export function renderGalleryImage(
	i: NonNullable<Component["items"]>[number],
): string {
	return `<div class="gallery-item">${media(i.media.url, "gallery-img", i.description)}</div>`;
}

/** Where a nested list of components is drawn: inside another component. */
type Nested = {
	/** each button's position in the whole message */
	index: Map<Component, number>;
	/** the list's path in the JSON */
	at: string;
	/** in a section: (editing) its texts get no slot to drop a button beside them */
	inSection: boolean;
};

/** A message's components: action rows or a components v2 layout. */
export function renderComponents(
	list: Component[],
	m: ViewMessage,
	ctx: RenderContext,
	nested?: Nested,
): string {
	const index = nested?.index ?? buttonIndexes(m);
	const base = nested?.at ?? "components";
	const slots = !nested?.inSection;
	/** the components of the part at `at`, drawn inside it */
	const inner = (parts: Component[], at: string, inSection = false) =>
		renderComponents(parts, m, ctx, {
			index,
			at: `${at}/components`,
			inSection,
		});
	return list
		.map((c, i) => part(component(c, `${base}/${i}`), `${base}/${i}`, ctx))
		.join("");

	function component(c: Component, at: string): string {
		switch (c.type) {
			case COMPONENT.ROW:
				return `<div class="row"${dropList(`${at}/components`, ctx)}>${(
					c.components ?? []
				)
					.map((x, j) =>
						part(
							x.type === COMPONENT.BUTTON
								? renderButton(x, m, index)
								: renderSelect(x, m, ctx.names),
							`${at}/components/${j}`,
							ctx,
						),
					)
					.join("")}</div>`;
			case COMPONENT.TEXT_DISPLAY: {
				const html = `<div class="text-display">${renderMarkdown(c.content ?? "", ctx)}</div>`;
				// editing: a button dropped beside a text makes it a section
				return ctx.edit && slots
					? `<div class="ed-text">${html}<div class="ed-slot"${dropList(`${at}/+accessory`, ctx)}></div></div>`
					: html;
			}
			case COMPONENT.SECTION: {
				const acc = c.accessory;
				const side = !acc
					? ""
					: part(
							acc.type === COMPONENT.THUMBNAIL
								? spoiler(
										media(
											acc.media?.url ?? "",
											"thumbnail",
											acc.description,
										),
										acc.spoiler,
									)
								: renderButton(acc, m, index),
							`${at}/accessory`,
							ctx,
						);
				// the accessory first: a thumbnail floats, and the texts wrap around it
				return acc?.type === COMPONENT.THUMBNAIL
					? `<div class="section with-thumbnail"><div class="accessory">${side}</div><div class="section-texts"${dropList(`${at}/components`, ctx)}>${inner(c.components ?? [], at, true)}</div></div>`
					: // editing: the button can be dragged out (the section becomes its texts)
						`<div class="section"><div class="section-texts"${dropList(`${at}/components`, ctx)}>${inner(c.components ?? [], at, true)}</div><div class="accessory"${acc ? dropList(`${at}/+section`, ctx) : ""}>${side}</div></div>`;
			}
			case COMPONENT.THUMBNAIL:
				return spoiler(
					media(c.media?.url ?? "", "thumbnail", c.description),
					c.spoiler,
				);
			case COMPONENT.MEDIA_GALLERY:
				return gallery(c.items ?? []);
			case COMPONENT.FILE: {
				const name = (c.file?.url ?? "").replace(
					/^attachment:\/\//,
					"",
				);
				const size = m.attachments.find(
					(a) => a.filename === name,
				)?.size;
				return spoiler(fileCard(name, size), c.spoiler);
			}
			case COMPONENT.SEPARATOR:
				return `<div class="separator${c.divider === false ? "" : " divider"}${c.spacing === 2 ? " large" : ""}"></div>`;
			case COMPONENT.CONTAINER:
				return spoiler(
					`<div class="container${c.accent_color == null ? "" : " accent"}"${c.accent_color == null ? "" : ` style="--accent:${color(c.accent_color)}"`}>${
						// editing: the list is inside the padding, so a drop on the padding goes
						// before or after the container
						ctx.edit
							? `<div class="ed-inner"${dropList(`${at}/components`, ctx)}>${inner(c.components ?? [], at)}</div>`
							: inner(c.components ?? [], at)
					}</div>`,
					c.spoiler,
				);
			default:
				return `<div class="unknown">component type ${c.type}</div>`;
		}
	}
}

export function renderEmbed(e: Embed, ctx: RenderContext): string {
	const parts = [
		e.author
			? `<div class="embed-author">${escapeHtml(e.author.name)}</div>`
			: "",
		e.title
			? `<div class="embed-title">${
					e.url
						? `<a href="${escapeHtml(e.url)}" target="_blank" rel="noreferrer">${renderMarkdown(e.title, ctx)}</a>`
						: renderMarkdown(e.title, ctx)
				}</div>`
			: "",
		e.description
			? `<div class="embed-description">${renderMarkdown(e.description, ctx)}</div>`
			: "",
		e.fields?.length
			? `<div class="embed-fields">${e.fields
					.map(
						(f) =>
							`<div class="embed-field${f.inline ? " inline" : ""}"><div class="embed-field-name">${renderMarkdown(f.name, ctx)}</div><div class="embed-field-value">${renderMarkdown(f.value, ctx)}</div></div>`,
					)
					.join("")}</div>`
			: "",
		e.image ? media(e.image.url, "embed-image") : "",
		e.footer || e.timestamp
			? `<div class="embed-footer">${escapeHtml(
					[
						e.footer?.text,
						e.timestamp &&
							new Date(e.timestamp).toLocaleString("en-US"),
					]
						.filter((x) => x)
						.join(" • "),
				)}</div>`
			: "",
	];
	return `<div class="embed" style="border-left-color:${color(e.color)}"><div class="embed-body">${parts.join("")}</div>${
		e.thumbnail ? media(e.thumbnail.url, "embed-thumbnail") : ""
	}</div>`;
}

export function renderPoll(p: Poll, ctx: RenderContext): string {
	return `<div class="poll"><div class="poll-question">${renderMarkdown(p.question.text ?? "", ctx)}</div><div class="poll-hint">${p.allow_multiselect ? "Select one or more answers" : "Select one answer"}</div>${p.answers
		.map(
			(a) =>
				`<div class="poll-answer">${emoji(a.poll_media.emoji)}<span>${escapeHtml(a.poll_media.text ?? "")}</span><span class="poll-radio"></span></div>`,
		)
		.join(
			"",
		)}<div class="poll-footer">0 votes${p.duration ? ` • ${p.duration}h left` : ""}</div></div>`;
}

/** One message as the UI shows it. `grouped`: under the previous message by the same author. */
export function renderMessage(
	m: ViewMessage,
	ctx: RenderContext,
	opts: { grouped?: boolean } = {},
): string {
	const author = escapeHtml(m.author.name);
	const time = new Date(m.timestamp).toLocaleTimeString("en-US", {
		hour: "numeric",
		minute: "2-digit",
	});
	const mentionsMe = m.pings.everyone || m.pings.users.includes(ctx.me);
	const head = opts.grouped
		? ""
		: `<div class="msg-head"><span class="author${m.author.bot ? " bot" : ""}">${author}</span>${m.author.bot ? '<span class="app-tag">APP</span>' : ""}<span class="time">${escapeHtml(time)}</span></div>`;
	const loading = (m.flags & FLAG.LOADING) !== 0;
	const body = [
		loading
			? `<div class="thinking">${author} is thinking<span class="dots">…</span></div>`
			: "",
		m.content
			? part(
					`<div class="content${isJumbo(m.content) ? " jumbo" : ""}">${renderMarkdown(m.content, ctx)}${m.edited ? '<span class="edited">(edited)</span>' : ""}</div>`,
					"content",
					ctx,
				)
			: m.edited && !loading
				? '<span class="edited">(edited)</span>'
				: "",
		...m.embeds.map((e, i) =>
			part(renderEmbed(e, ctx), `embeds/${i}`, ctx),
		),
		m.components.length || ctx.edit
			? `<div class="components${m.flags & FLAG.V2 ? " v2" : ""}"${dropList("components", ctx)}>${renderComponents(m.components, m, ctx)}</div>`
			: "",
		// a components v2 message shows its files only through its file components
		...(m.flags & FLAG.V2
			? []
			: m.attachments.map((a) => fileCard(a.filename, a.size))),
		m.poll ? renderPoll(m.poll, ctx) : "",
		m.reactions.length
			? `<div class="reactions">${m.reactions
					.map(
						(r) =>
							`<button class="reaction${r.users.includes(nameOf(ctx.names, ctx.me) ?? "") ? " mine" : ""}" data-act="react" data-msg="${m.id}" data-emoji="${escapeHtml(r.emoji)}" title="${escapeHtml(r.users.join(", "))}">${reactionEmoji(r.emoji, ctx)}<span>${r.count}</span></button>`,
					)
					.join("")}</div>`
			: "",
		m.ephemeralFor
			? `<div class="ephemeral-note">👁 Only you can see this • <a href="#" data-act="hide" data-msg="${m.id}">Dismiss message</a></div>`
			: "",
	].join("");
	const reply = replyLine(m, ctx);
	const avatar = opts.grouped
		? `<div class="avatar-space"></div>`
		: `<div class="avatar" style="background:${avatarColor(m.author.name)}">${escapeHtml(m.author.name.slice(0, 1).toUpperCase())}</div>`;
	const classes = [
		"msg",
		opts.grouped ? "grouped" : "",
		mentionsMe ? "mentioned" : "",
		m.ephemeralFor ? "ephemeral" : "",
	]
		.filter((x) => x)
		.join(" ");
	// Discord offers no reactions or message commands on an ephemeral message; the
	// demo's own JSON button (Copy JSON, Open in editor) is on every message
	const json = `<button data-act="msg-json" data-msg="${m.id}" title="JSON: copy it, or open it in the editor"><span class="json-icon">{ }</span></button>`;
	const tools = m.ephemeralFor
		? `<div class="msg-tools">${json}</div>`
		: `<div class="msg-tools">${json}<span class="tools-separator"></span>${QUICK_REACTIONS.map((e) => `<button data-act="react" data-msg="${m.id}" data-emoji="${e}" title="Click to react with ${e}"><span class="quick-emoji">${e}</span></button>`).join("")}<span class="tools-separator"></span><button data-act="add-reaction" data-msg="${m.id}" title="Add Reaction">${icon(ICON.addReaction)}</button><button data-act="more" data-msg="${m.id}" title="More">${icon(ICON.more)}</button></div>`;
	return `<div class="${classes}" data-id="${m.id}">${reply}<div class="msg-main">${avatar}<div class="msg-body">${head}${body}</div></div>${tools}</div>`;
}

/** The hover bar's quick reactions (Discord shows the user's most used ones). */
const QUICK_REACTIONS = ["👍", "❤️", "😂"];

/** Discord's icons for the hover bar (24×24 paths). */
const ICON = {
	addReaction:
		'<path fill="currentColor" fill-rule="evenodd" d="M12 23a11 11 0 1 0 0-22 11 11 0 0 0 0 22ZM6.5 13a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Zm11 0a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Zm-9.8 1.17a1 1 0 0 1 1.39.27 3.5 3.5 0 0 0 5.82 0 1 1 0 0 1 1.66 1.12 5.5 5.5 0 0 1-9.14 0 1 1 0 0 1 .27-1.4Z" clip-rule="evenodd"/>',
	more: '<path fill="currentColor" fill-rule="evenodd" d="M4 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm10-2a2 2 0 1 1-4 0 2 2 0 0 1 4 0Zm8 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z" clip-rule="evenodd"/>',
};

function icon(path: string): string {
	return `<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
}

/** Discord's apps icon, before the command's name in "X used <command>". */
const APPS_ICON =
	'<svg class="apps-icon" width="10" height="10" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M2.06 7.61c-.25.95.31 1.92 1.26 2.18l4.3 1.15c.94.25 1.91-.31 2.17-1.26l1.15-4.3c.25-.94-.31-1.91-1.26-2.17l-4.3-1.15c-.94-.25-1.91.31-2.17 1.26l-1.15 4.3ZM12.98 7.87a2 2 0 0 0 1.75 2.95H20a2 2 0 0 0 1.76-2.95l-2.63-4.83a2 2 0 0 0-3.51 0l-2.63 4.83ZM5.86 13.27a.89.89 0 0 1 1.28 0l.75.77a.9.9 0 0 0 .54.26l1.06.12c.5.06.85.52.8 1.02l-.13 1.08c-.02.2.03.42.14.6l.56.92c.27.43.14 1-.28 1.26l-.9.58a.92.92 0 0 0-.37.48l-.36 1.02a.9.9 0 0 1-1.15.57l-1-.36a.89.89 0 0 0-.6 0l-1 .36a.9.9 0 0 1-1.15-.57l-.36-1.02a.92.92 0 0 0-.37-.48l-.9-.58a.93.93 0 0 1-.28-1.26l.56-.93c.11-.17.16-.38.14-.59l-.12-1.08c-.06-.5.3-.96.8-1.02l1.05-.12a.9.9 0 0 0 .54-.26l.75-.77ZM18.52 13.71a1.1 1.1 0 0 0-2.04 0l-.46 1.24c-.19.5-.57.88-1.07 1.07l-1.24.46a1.1 1.1 0 0 0 0 2.04l1.24.46c.5.19.88.57 1.07 1.07l.46 1.24c.35.95 1.7.95 2.04 0l.46-1.24c.19-.5.57-.88 1.07-1.07l1.24-.46a1.1 1.1 0 0 0 0-2.04l-1.24-.46a1.8 1.8 0 0 1-1.07-1.07l-.46-1.24Z"/></svg>';

/** A small round avatar for the reply bar. */
function smallAvatar(name: string): string {
	return `<span class="avatar small" style="background:${avatarColor(name)}">${escapeHtml(name.slice(0, 1).toUpperCase())}</span>`;
}

/**
 * The bar above a message: the message it replies to (or whose component it answers), or
 * who used which command, with Discord's spine from the avatar.
 */
function replyLine(m: ViewMessage, ctx: RenderContext): string {
	const spine = '<span class="spine"></span>';
	if (m.reply && "deleted" in m.reply)
		return `<div class="reply-line">${spine}<span class="avatar small deleted"></span><span class="reply-preview deleted">Original message was deleted</span></div>`;
	if (m.reply) {
		const r = m.reply;
		const preview = r.content.trim()
			? renderMarkdown(r.content.replace(/\s*\n\s*/g, " "), ctx)
			: "<em>Click to see attachment</em>";
		return `<div class="reply-line">${spine}${smallAvatar(r.author)}${r.bot ? '<span class="app-tag">APP</span>' : ""}<span class="reply-name">${r.ping ? "@" : ""}${escapeHtml(r.author)}</span><span class="reply-preview">${preview}</span></div>`;
	}
	if (!m.interaction) return "";
	const i = m.interaction;
	return `<div class="reply-line">${spine}${smallAvatar(i.user)}<span class="reply-name">${escapeHtml(i.user)}</span><span class="reply-used">used</span>${i.name ? `<span class="cmd">${APPS_ICON}${escapeHtml(i.name)}</span>` : '<span class="reply-used">a component</span>'}</div>`;
}

function reactionEmoji(e: string, ctx: RenderContext): string {
	const custom = /^:(\w+):$/.exec(e);
	if (!custom) return `<span>${escapeHtml(e)}</span>`;
	const id = Object.entries(ctx.names).find(
		([, n]) => n.kind === "emoji" && n.name === custom[1],
	)?.[0];
	return id
		? `<img class="emoji" src="${emojiUrl(id)}" alt="${escapeHtml(e)}">`
		: `<span>${escapeHtml(e)}</span>`;
}

/** A channel's messages for one user (theirs and everyone's but others' ephemeral ones). */
export function renderMessages(
	messages: ViewMessage[],
	ctx: RenderContext,
	hidden: Set<string> = new Set(),
): string {
	let prev: ViewMessage | undefined;
	return messages
		.filter((m) => !hidden.has(m.id))
		.map((m) => {
			const grouped =
				prev !== undefined &&
				prev.author.id === m.author.id &&
				!m.interaction &&
				!m.reply &&
				!prev.ephemeralFor &&
				!m.ephemeralFor &&
				Date.parse(m.timestamp) - Date.parse(prev.timestamp) <
					5 * 60_000;
			prev = m;
			return renderMessage(m, ctx, { grouped });
		})
		.join("");
}

// ---------------------------------------------------------------- modals

function field(
	label: string | undefined,
	description: string | undefined,
	input: Component,
	entities: Entities,
): string {
	const key = escapeHtml(label ?? input.custom_id ?? "");
	const req = input.required !== false && input.type !== COMPONENT.CHECKBOX;
	// a required field blocks Submit, as in Discord (its client checks, not the bot)
	const name = `name="${key}" data-type="${input.type}"${req && input.type !== COMPONENT.CHECKBOX_GROUP && input.type !== COMPONENT.FILE_UPLOAD ? " required" : ""}`;
	// the player finds a field by the key a flow gives it: its label or custom_id
	const id = input.custom_id
		? ` data-custom-id="${escapeHtml(input.custom_id)}"`
		: "";
	const head = label
		? `<div class="field-label">${escapeHtml(label)}${req ? '<span class="req">*</span>' : ""}</div>${
				description
					? `<div class="field-description">${escapeHtml(description)}</div>`
					: ""
			}`
		: "";
	const many = (input.max_values ?? 1) > 1;
	const options = (
		list: { label: string; value: string; default?: boolean }[],
	) =>
		list
			.map(
				(o) =>
					`<option value="${escapeHtml(o.value)}"${o.default ? " selected" : ""}>${escapeHtml(o.label)}</option>`,
			)
			.join("");
	const chosen = new Set(
		(input.default_values ?? []).map((v) => entities.names?.[v.id]),
	);
	const named = (list: string[], prefix: string) =>
		options(
			list.map((n) => ({
				label: prefix + n,
				value: n,
				default: chosen.has(n),
			})),
		);
	let control: string;
	switch (input.type) {
		case COMPONENT.TEXT_INPUT:
			control =
				input.style === 2
					? `<textarea ${name} rows="4"${input.max_length ? ` maxlength="${input.max_length}"` : ""} placeholder="${escapeHtml(input.placeholder ?? "")}">${escapeHtml(String(input.value ?? ""))}</textarea>`
					: `<input ${name} type="text" value="${escapeHtml(String(input.value ?? ""))}"${input.max_length ? ` maxlength="${input.max_length}"` : ""} placeholder="${escapeHtml(input.placeholder ?? "")}">`;
			break;
		case COMPONENT.STRING_SELECT:
			// the step names options by label
			control = `<select ${name}${many ? " multiple" : ""}>${many ? "" : '<option value=""></option>'}${options((input.options ?? []).map((o) => ({ ...o, value: o.label })))}</select>`;
			break;
		case COMPONENT.USER_SELECT:
			control = `<select ${name}${many ? " multiple" : ""}>${many ? "" : '<option value=""></option>'}${named(entities.users, "@")}</select>`;
			break;
		case COMPONENT.ROLE_SELECT:
			control = `<select ${name}${many ? " multiple" : ""}>${many ? "" : '<option value=""></option>'}${named(entities.roles, "@")}</select>`;
			break;
		case COMPONENT.MENTIONABLE_SELECT:
			control = `<select ${name}${many ? " multiple" : ""}>${many ? "" : '<option value=""></option>'}${named([...entities.users, ...entities.roles], "@")}</select>`;
			break;
		case COMPONENT.CHANNEL_SELECT:
			control = `<select ${name}${many ? " multiple" : ""}>${many ? "" : '<option value=""></option>'}${named(entities.channels, "#")}</select>`;
			break;
		case COMPONENT.FILE_UPLOAD:
			control = `<input ${name} type="text" placeholder="file names, comma-separated (the demo uploads empty files)"><div class="field-description">${escapeHtml(
				(input.file_types ?? []).join(", ") || "any file",
			)}</div>`;
			break;
		case COMPONENT.RADIO_GROUP:
			control = `<div class="choices">${(input.options ?? [])
				.map(
					(o) =>
						`<label class="choice"><input type="radio" ${name} value="${escapeHtml(o.label)}"${o.default ? " checked" : ""}><span>${escapeHtml(o.label)}</span>${o.description ? `<small>${escapeHtml(o.description)}</small>` : ""}</label>`,
				)
				.join("")}</div>`;
			break;
		case COMPONENT.CHECKBOX_GROUP:
			control = `<div class="choices">${(input.options ?? [])
				.map(
					(o) =>
						`<label class="choice"><input type="checkbox" ${name} value="${escapeHtml(o.label)}"${o.default ? " checked" : ""}><span>${escapeHtml(o.label)}</span>${o.description ? `<small>${escapeHtml(o.description)}</small>` : ""}</label>`,
				)
				.join("")}</div>`;
			break;
		case COMPONENT.CHECKBOX:
			control = `<label class="choice"><input type="checkbox" ${name}${input.value === true ? " checked" : ""}><span>${escapeHtml(label ?? "")}</span></label>`;
			return `<div class="field"${id}>${description ? `<div class="field-description">${escapeHtml(description)}</div>` : ""}${control}</div>`;
		default:
			control = `<div class="unknown">input type ${input.type}</div>`;
	}
	return `<div class="field"${id}>${head}${control}</div>`;
}

/** A modal as a form; each field's name is its label (or custom_id), as the `submit` step takes. */
export function renderModal(
	modal: { title: string; components: Component[] },
	entities: Entities,
	ctx: RenderContext,
): string {
	const fields = modal.components
		.map((c, i) => {
			const at = `components/${i}`;
			if (c.type !== COMPONENT.ROW)
				return part(renderModalPart(c, entities, ctx), at, ctx);
			return (c.components ?? [])
				.map((x, j) =>
					part(
						field(x.label, undefined, x, entities),
						`${at}/components/${j}`,
						ctx,
					),
				)
				.join("");
		})
		.join("");
	return `<form class="modal" data-act="submit-modal"><div class="modal-head">${part(`<div class="modal-title">${escapeHtml(modal.title)}</div>`, "title", ctx)}<button type="button" class="modal-close" data-act="close-modal">✕</button></div><div class="modal-fields"${dropList("components", ctx)}>${fields}</div><div class="modal-foot"><button type="button" class="btn btn-plain" data-act="close-modal">Cancel</button><button type="submit" class="btn btn-primary">Submit</button></div></form>`;
}

/** One part of a modal: a text, or a labelled input. */
export function renderModalPart(
	c: Component,
	entities: Entities,
	ctx: RenderContext,
): string {
	if (c.type === COMPONENT.TEXT_DISPLAY)
		return `<div class="text-display">${renderMarkdown(c.content ?? "", ctx)}</div>`;
	if (c.type === COMPONENT.LABEL && c.component)
		return field(c.label, c.description, c.component, entities);
	return `<div class="unknown">component type ${c.type}</div>`;
}

/** The text of the buttons of a message, by position (for steps that name a button). */
export function buttonLabels(m: ViewMessage): string[] {
	return allComponents(m.components)
		.filter((c) => c.type === COMPONENT.BUTTON)
		.map(buttonText);
}
