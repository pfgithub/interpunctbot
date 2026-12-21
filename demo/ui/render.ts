// What the demo UI draws: messages (content, embeds, attachments, polls, reactions),
// components (buttons, selects, overflow menus, components v2 layouts with collapsibles)
// and modals, as HTML strings.
// Interactive parts carry data-act attributes that app.ts handles. Plain functions
// (tests/unit/demo/ui/render.test.ts).

import {
	allComponents,
	BUTTON_STYLE,
	buttonText,
	COMPONENT,
	FLAG,
	MENU_ITEM_STYLE,
	nameOf,
	pressable,
	SELECT_KIND,
	type Component,
	type Embed,
	type Names,
	type Poll,
	type ViewMessage,
} from "../../sim/flow/view.ts";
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
};

/** Entities a modal's selects offer (names; the step sends names). */
export type Entities = {
	users: string[];
	roles: string[];
	channels: string[];
	/** an entity select's default values (ids) by their names */
	names?: Record<string, string>;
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
		return `<img class="emoji" src="${emojiUrl(e.id, { animated: e.animated, name: e.name ?? "" })}" alt=":${escapeHtml(e.name ?? "")}:">`;
	return escapeHtml(e.name ?? "");
}

function color(n: number | null | undefined): string {
	return n == null ? "var(--border)" : `#${n.toString(16).padStart(6, "0")}`;
}

/**
 * The position of each button and overflow menu item in the message (1-based), as the
 * flow's `click: n` counts.
 */
function buttonIndexes(m: ViewMessage): Map<Component, number> {
	const map = new Map<Component, number>();
	allComponents(m.components)
		.filter(pressable)
		.forEach((b, i) => map.set(b, i + 1));
	return map;
}

function renderButton(
	b: Component,
	m: ViewMessage,
	index: Map<Component, number>,
): string {
	const style = BUTTON_STYLE[b.style ?? 2] ?? "secondary";
	const inner = `${emoji(b.emoji)}${b.label ? `<span>${escapeHtml(b.label)}</span>` : ""}`;
	if (b.url)
		return (
			`<a class="btn btn-link${b.disabled ? " disabled" : ""}" href="${escapeHtml(b.url)}" target="_blank" rel="noreferrer"` +
			`${b.disabled ? ' aria-disabled="true" tabindex="-1"' : ""}>${inner}<span class="ext">↗</span></a>`
		);
	return `<button class="btn btn-${style}" data-act="click" data-msg="${m.id}" data-index="${index.get(b) ?? 0}"${b.disabled ? " disabled" : ""}>${inner}</button>`;
}

/** An overflow menu's item: an action (red when it's a danger one) or a link. */
function menuItem(
	c: Component,
	m: ViewMessage,
	index: Map<Component, number>,
): string {
	const style = MENU_ITEM_STYLE[c.style ?? 1] ?? "default";
	const inner =
		`${emoji(c.emoji)}<span class="menu-item-text"><span>${escapeHtml(c.label ?? "")}</span>` +
		`${c.description ? `<small>${escapeHtml(c.description)}</small>` : ""}</span>`;
	if (c.url)
		return `<a class="menu-item${c.disabled ? " disabled" : ""}" href="${escapeHtml(c.url)}" target="_blank" rel="noreferrer"${c.disabled ? ' aria-disabled="true" tabindex="-1"' : ""}>${inner}<span class="ext">↗</span></a>`;
	return `<button class="menu-item menu-${style}" data-act="click" data-msg="${m.id}" data-index="${index.get(c) ?? 0}"${c.disabled ? " disabled" : ""}>${inner}</button>`;
}

/**
 * An overflow menu: a ⋯ button that opens its items in groups (each under its label).
 * Its items are pressed as buttons are (data-act="click").
 */
function overflowMenu(
	c: Component,
	m: ViewMessage,
	index: Map<Component, number>,
): string {
	const groups = (c.groups ?? [])
		.map(
			(g) =>
				`<div class="menu-group">${g.label ? `<div class="menu-group-label">${escapeHtml(g.label)}</div>` : ""}${g.components
					.map((x) => menuItem(x, m, index))
					.join("")}</div>`,
		)
		.join("");
	return (
		`<div class="overflow"><button type="button" class="btn btn-secondary overflow-toggle" data-act="toggle-menu" aria-label="More" title="More">⋯</button>` +
		`<div class="overflow-panel">${groups}</div></div>`
	);
}

/** A button, select or overflow menu of a row (or a section's accessory). */
function control(
	c: Component,
	m: ViewMessage,
	index: Map<Component, number>,
	names: Names,
): string {
	if (c.type === COMPONENT.BUTTON) return renderButton(c, m, index);
	if (c.type === COMPONENT.OVERFLOW_MENU) return overflowMenu(c, m, index);
	return renderSelect(c, m, names);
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

function renderSelect(s: Component, m: ViewMessage, names: Names): string {
	const kind = SELECT_KIND[s.type] ?? "string";
	return (
		`<button class="select" data-act="open-select" data-msg="${m.id}" data-custom-id="${escapeHtml(s.custom_id ?? "")}" data-kind="${kind}"${s.disabled ? " disabled" : ""}>` +
		`<span>${selectSummary(s, names)}</span><span class="chevron">▾</span></button>`
	);
}

// Pictures posted in Discord. A file's link there (cdn.discordapp.com or
// media.discordapp.net, /attachments/) loads in a browser only with its signature (`ex`,
// `is`, `hm`), which runs out after about a day; Discord itself shows the file without one.
// A design keeps its pictures' links without the signature (the bot's pictureLink), so a
// design that comes back from Discord can't show its pictures here: they are drawn as a
// box that says so. The editor remembers the signed links it has seen (setPictureLinks).

/** A file's link from Discord: the link without its signature, and when that runs out (ms). */
export function discordFile(
	url: string,
): { unsigned: string; expires?: number } | undefined {
	let u: URL;
	try {
		u = new URL(url);
	} catch {
		return undefined;
	}
	if (
		u.protocol !== "https:" ||
		!["cdn.discordapp.com", "media.discordapp.net"].includes(u.hostname) ||
		!/^\/(ephemeral-)?attachments\//.test(u.pathname)
	)
		return undefined;
	const ex = u.searchParams.get("ex");
	for (const k of ["ex", "is", "hm"]) u.searchParams.delete(k);
	const expires =
		ex && /^[0-9a-f]+$/i.test(ex) ? parseInt(ex, 16) * 1000 : undefined;
	return { unsigned: u.toString(), ...(expires ? { expires } : {}) };
}

/** The signed link the page knows for an unsigned one, if any (the editor's memory). */
let signedLink: (unsigned: string) => string | undefined = () => undefined;

/** Where the page finds a signed link for a picture whose link has none (or an old one). */
export function setPictureLinks(
	find: (unsigned: string) => string | undefined,
): void {
	signedLink = find;
}

/** The box a picture that can't load here is drawn as: what it is and where it shows. */
function pictureNote(
	cls: string,
	url: string,
	alt: string,
	why: string,
): string {
	const name = decodeURIComponent(
		new URL(url).pathname.split("/").pop() ?? "",
	);
	return (
		`<div class="${cls} picture-note" role="img" aria-label="${escapeHtml(alt || name)}" title="${escapeHtml(why)}">` +
		`<span class="picture-note-icon">🖼️</span>` +
		`<span class="picture-note-name">${escapeHtml(name)}</span>` +
		`<span class="picture-note-why">${escapeHtml(why)}</span></div>`
	);
}

const FRESH_LINK =
	"Paste a fresh Copy Media Link of it to see it here for a day.";

function media(url: string, cls: string, alt = ""): string {
	const file = discordFile(url);
	let src = url;
	let title = alt;
	if (file) {
		const now = Date.now();
		const signed = [url, signedLink(file.unsigned)]
			.map((u) => (u ? { u, f: discordFile(u) } : undefined))
			.find((x) => x?.f?.expires !== undefined && x.f.expires > now);
		if (!signed)
			return pictureNote(
				cls,
				url,
				alt,
				file.expires
					? `Shows in Discord. This link's signature ran out, so it doesn't show here. ${FRESH_LINK}`
					: `Shows in Discord. A link without its signature doesn't show here. ${FRESH_LINK}`,
			);
		src = signed.u;
		title = `${alt ? alt + " · " : ""}Shows here until ${new Date(signed.f!.expires!).toLocaleString()}; in Discord for good.`;
	}
	return `<img class="${cls}" src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" title="${escapeHtml(title)}" loading="lazy" onerror="this.classList.add('broken')">`;
}

/**
 * A media gallery in Discord's mosaic: rows of 1, 2 or 3 (3: square), except 3 items (a
 * large one beside two stacked) and 4 (two by two).
 */
function gallery(items: NonNullable<Component["items"]>): string {
	const item = (i: (typeof items)[number]) =>
		`<div class="gallery-item">${spoiler(media(i.media?.url ?? "", "gallery-img", i.description), i.spoiler)}</div>`;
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
const FILE_ICON = [
	'<svg class="file-icon" width="30" height="40" viewBox="0 0 72 96" aria-hidden="true">',
	'<path d="m72 29.3v60.3c0 2.24 0 3.36-.44 4.22-.38.74-1 1.36-1.74 1.74-.86.44-1.98.44-4.22.44h-59.2c-2.24 0-3.36 0-4.22-.44-.74-.38-1.36-1-1.74-1.74-.44-.86-.44-1.98-.44-4.22v-83.2c0-2.24 0-3.36.44-4.22.38-.74 1-1.36 1.74-1.74.86-.44 1.98-.44 4.22-.44h36.3c1.96 0 2.94 0 3.86.22.5.12.98.28 1.44.5v16.88c0 2.24 0 3.36.44 4.22.38.74 1 1.36 1.74 1.74.86.44 1.98.44 4.22.44h16.88c.22.46.38.94.5 1.44.22.92.22 1.9.22 3.86z" fill="#d3d6fd"/>',
	'<path d="m68.26 20.26c1.38 1.38 2.06 2.06 2.56 2.88.18.28.32.56.46.86h-16.88c-2.24 0-3.36 0-4.22-.44-.74-.38-1.36-1-1.74-1.74-.44-.86-.44-1.98-.44-4.22v-16.880029c.3.14.58.28.86.459999.82.5 1.5 1.18 2.88 2.56z" fill="#939bf9"/>',
	'<path clip-rule="evenodd" d="m56 40h-16v4h16zm0 12h-16v4h16zm-40 12h40v4h-40zm40 12h-40v4h40zm-30-20h-4v-12h-6v-4h16v4h-6z" fill="#5865f2" fill-rule="evenodd"/>',
	"</svg>",
].join("");

export function fileCard(name: string, size?: number, text?: string): string {
	const card = `<div class="file">${FILE_ICON}<div class="file-inner"><div class="file-name">${escapeHtml(name)}</div>${size === undefined ? "" : `<div class="file-size">${size} bytes</div>`}</div></div>`;
	// Discord shows a text file's start above its name
	return text === undefined
		? card
		: `<div class="file-text"><pre>${escapeHtml(text)}</pre>${card}</div>`;
}

/** Hidden behind Discord's spoiler cover until clicked (`hide` false: as is). */
function spoiler(html: string, hide: boolean | undefined): string {
	return hide
		? `<div class="spoiler-box" data-act="spoiler"><div class="spoiler-inner">${html}</div><span class="spoiler-warning">Spoiler</span></div>`
		: html;
}

/** A text display's markdown. */
function textDisplay(c: Component, ctx: MdContext): string {
	return `<div class="text-display">${renderMarkdown(c.content ?? "", ctx)}</div>`;
}

/** A separator: a line unless `divider` is false, larger with spacing 2. */
function separator(c: Component): string {
	return `<div class="separator${c.divider === false ? "" : " divider"}${c.spacing === 2 ? " large" : ""}"></div>`;
}

/** A thumbnail's picture. */
function thumbnail(c: Component): string {
	return media(c.media?.url ?? "", "thumbnail", c.description);
}

/** The file a file component shows: its `attachment://` name. */
function fileName(c: Component): string {
	return (c.file?.url ?? "").replace(/^attachment:\/\//, "");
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
		case COMPONENT.OVERFLOW_MENU:
			return overflowMenu(c, m, new Map());
		case COMPONENT.STRING_SELECT:
		case COMPONENT.USER_SELECT:
		case COMPONENT.ROLE_SELECT:
		case COMPONENT.MENTIONABLE_SELECT:
		case COMPONENT.CHANNEL_SELECT:
			return renderSelect(c, m, ctx.names);
		case COMPONENT.TEXT_DISPLAY:
			return textDisplay(c, ctx);
		case COMPONENT.SEPARATOR:
			return separator(c);
		case COMPONENT.FILE:
			return spoiler(fileCard(fileName(c)), c.spoiler);
		case COMPONENT.THUMBNAIL:
			return thumbnail(c);
		default:
			return `<div class="unknown">component type ${c.type}</div>`;
	}
}

/** One image of a media gallery, filling the box the canvas gives it. */
export function renderGalleryImage(
	i: NonNullable<Component["items"]>[number],
): string {
	return `<div class="gallery-item">${media(i.media?.url ?? "", "gallery-img", i.description)}</div>`;
}

/** What drawing a message's components needs: the message, its buttons' positions, and how to draw the parts inside a part. */
type ComponentsAt = {
	m: ViewMessage;
	ctx: RenderContext;
	index: Map<Component, number>;
	inner: (parts: Component[]) => string;
};

/** A section's accessory: a thumbnail, a button, an overflow menu, or nothing. */
function accessoryHtml(acc: Component | undefined, at: ComponentsAt): string {
	if (!acc) return "";
	if (acc.type === COMPONENT.THUMBNAIL)
		return spoiler(thumbnail(acc), acc.spoiler);
	return control(acc, at.m, at.index, at.ctx.names);
}

/**
 * A collapsible: each part a label (and description) that opens its components below it.
 * Each viewer opens and closes them for themselves, as in Discord (no interaction).
 */
function collapsible(c: Component, { inner }: ComponentsAt): string {
	return `<div class="collapsible">${(c.items ?? [])
		.map(
			(i) =>
				`<details class="collapsible-item"${i.expanded ? " open" : ""}><summary>` +
				`<span class="collapsible-head"><span class="collapsible-label">${escapeHtml(i.label ?? "")}</span>` +
				`${i.description ? `<span class="collapsible-description">${escapeHtml(i.description)}</span>` : ""}</span>` +
				`<span class="chevron">▾</span></summary><div class="collapsible-body">${inner(i.components ?? [])}</div></details>`,
		)
		.join("")}</div>`;
}

/** A section: its texts, and the button or thumbnail beside them. */
function section(c: Component, at: ComponentsAt): string {
	const acc = c.accessory;
	const side = accessoryHtml(acc, at);
	// the accessory first: a thumbnail floats, and the texts wrap around it
	return acc?.type === COMPONENT.THUMBNAIL
		? `<div class="section with-thumbnail"><div class="accessory">${side}</div><div class="section-texts">${at.inner(c.components ?? [])}</div></div>`
		: `<div class="section"><div class="section-texts">${at.inner(c.components ?? [])}</div><div class="accessory">${side}</div></div>`;
}

/** Each kind of component a message has, by its type. */
const COMPONENTS: Record<number, (c: Component, at: ComponentsAt) => string> = {
	[COMPONENT.ROW]: (c, { m, ctx, index }) =>
		`<div class="row">${(c.components ?? [])
			.map((x) => control(x, m, index, ctx.names))
			.join("")}</div>`,
	[COMPONENT.TEXT_DISPLAY]: (c, { ctx }) => textDisplay(c, ctx),
	[COMPONENT.SECTION]: section,
	[COMPONENT.THUMBNAIL]: (c) => spoiler(thumbnail(c), c.spoiler),
	[COMPONENT.MEDIA_GALLERY]: (c) => gallery(c.items ?? []),
	[COMPONENT.FILE]: (c, { m }) => {
		const name = fileName(c);
		const file = m.attachments.find((a) => a.filename === name);
		return spoiler(fileCard(name, file?.size, file?.text), c.spoiler);
	},
	[COMPONENT.SEPARATOR]: separator,
	[COMPONENT.COLLAPSIBLE]: collapsible,
	[COMPONENT.CONTAINER]: (c, { inner }) =>
		spoiler(
			`<div class="container${c.accent_color == null ? "" : " accent"}"${c.accent_color == null ? "" : ` style="--accent:${color(c.accent_color)}"`}>${inner(c.components ?? [])}</div>`,
			c.spoiler,
		),
};

/**
 * A message's components: action rows or a components v2 layout. `index`: each button's
 * position in the whole message (a nested list gets its message's).
 */
export function renderComponents(
	list: Component[],
	m: ViewMessage,
	ctx: RenderContext,
	index: Map<Component, number> = buttonIndexes(m),
): string {
	const at: ComponentsAt = {
		m,
		ctx,
		index,
		inner: (parts) => renderComponents(parts, m, ctx, index),
	};
	return list
		.map((c) => {
			const draw = COMPONENTS[c.type];
			return draw
				? draw(c, at)
				: `<div class="unknown">component type ${c.type}</div>`;
		})
		.join("");
}

export function renderEmbed(e: Embed, ctx: RenderContext): string {
	const parts = [
		e.author
			? `<div class="embed-author">${escapeHtml(e.author.name)}</div>`
			: "",
		e.title
			? `<div class="embed-title">${embedTitle(e, e.title, ctx)}</div>`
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

/** An embed's title, a link when the embed has a url. */
function embedTitle(e: Embed, title: string, ctx: RenderContext): string {
	const html = renderMarkdown(title, ctx);
	return e.url
		? `<a href="${escapeHtml(e.url)}" target="_blank" rel="noreferrer">${html}</a>`
		: html;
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

const EDITED = '<span class="edited">(edited)</span>';

/** A message's text with its (edited) mark; a message still thinking has neither. */
function contentHtml(
	m: ViewMessage,
	loading: boolean,
	ctx: RenderContext,
): string {
	if (m.content)
		return `<div class="content${isJumbo(m.content) ? " jumbo" : ""}">${renderMarkdown(m.content, ctx)}${m.edited ? EDITED : ""}</div>`;
	return m.edited && !loading ? EDITED : "";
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
		contentHtml(m, loading, ctx),
		...m.embeds.map((e) => renderEmbed(e, ctx)),
		m.components.length
			? `<div class="components${m.flags & FLAG.V2 ? " v2" : ""}">${renderComponents(m.components, m, ctx)}</div>`
			: "",
		// a components v2 message shows its files only through its file components
		...(m.flags & FLAG.V2
			? []
			: // Discord hides a file named SPOILER_… behind its spoiler cover
				m.attachments.map((a) =>
					spoiler(
						fileCard(a.filename, a.size, a.text),
						a.filename.startsWith("SPOILER_"),
					),
				)),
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
	const tools = `<div class="msg-tools">${json}${m.ephemeralFor ? "" : reactionTools(m.id)}</div>`;
	return `<div class="${classes}" data-id="${m.id}">${reply}<div class="msg-main">${avatar}<div class="msg-body">${head}${body}</div></div>${tools}</div>`;
}

/** The hover bar's buttons after the JSON one: quick reactions, Add Reaction and More. */
function reactionTools(id: string): string {
	const gap = '<span class="tools-separator"></span>';
	const quick = QUICK_REACTIONS.map(
		(e) =>
			`<button data-act="react" data-msg="${id}" data-emoji="${e}" title="Click to react with ${e}">` +
			`<span class="quick-emoji">${e}</span></button>`,
	).join("");
	const add = `<button data-act="add-reaction" data-msg="${id}" title="Add Reaction">${icon(ICON.addReaction)}</button>`;
	const more = `<button data-act="more" data-msg="${id}" title="More">${icon(ICON.more)}</button>`;
	return `${gap}${quick}${gap}${add}${more}`;
}

/** The hover bar's quick reactions (Discord shows the user's most used ones). */
/** The reactions on a message's hover bar. */
export const QUICK_REACTIONS = ["👍", "❤️", "😂"];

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
export const APPS_ICON = [
	'<svg class="apps-icon" width="10" height="10" viewBox="0 0 24 24" aria-hidden="true">',
	'<path fill="currentColor" d="',
	"M2.06 7.61c-.25.95.31 1.92 1.26 2.18l4.3 1.15c.94.25 1.91-.31 2.17-1.26l1.15-4.3c.25-.94-.31-1.91-1.26-2.17l-4.3-1.15c-.94-.25-1.91.31-2.17 1.26l-1.15 4.3Z",
	"M12.98 7.87a2 2 0 0 0 1.75 2.95H20a2 2 0 0 0 1.76-2.95l-2.63-4.83a2 2 0 0 0-3.51 0l-2.63 4.83Z",
	"M5.86 13.27a.89.89 0 0 1 1.28 0l.75.77a.9.9 0 0 0 .54.26l1.06.12c.5.06.85.52.8 1.02l-.13 1.08c-.02.2.03.42.14.6l.56.92c.27.43.14 1-.28 1.26l-.9.58a.92.92 0 0 0-.37.48l-.36 1.02a.9.9 0 0 1-1.15.57l-1-.36a.89.89 0 0 0-.6 0l-1 .36a.9.9 0 0 1-1.15-.57l-.36-1.02a.92.92 0 0 0-.37-.48l-.9-.58a.93.93 0 0 1-.28-1.26l.56-.93c.11-.17.16-.38.14-.59l-.12-1.08c-.06-.5.3-.96.8-1.02l1.05-.12a.9.9 0 0 0 .54-.26l.75-.77Z",
	"M18.52 13.71a1.1 1.1 0 0 0-2.04 0l-.46 1.24c-.19.5-.57.88-1.07 1.07l-1.24.46a1.1 1.1 0 0 0 0 2.04l1.24.46c.5.19.88.57 1.07 1.07l.46 1.24c.35.95 1.7.95 2.04 0l.46-1.24c.19-.5.57-.88 1.07-1.07l1.24-.46a1.1 1.1 0 0 0 0-2.04l-1.24-.46a1.8 1.8 0 0 1-1.07-1.07l-.46-1.24Z",
	'"/>',
	"</svg>",
].join("");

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
		const tag = r.bot ? '<span class="app-tag">APP</span>' : "";
		const name = `<span class="reply-name">${r.ping ? "@" : ""}${escapeHtml(r.author)}</span>`;
		return `<div class="reply-line">${spine}${smallAvatar(r.author)}${tag}${name}<span class="reply-preview">${preview}</span></div>`;
	}
	if (!m.interaction) return "";
	const i = m.interaction;
	const used = i.name
		? `<span class="cmd">${APPS_ICON}${escapeHtml(i.name)}</span>`
		: '<span class="reply-used">a component</span>';
	return `<div class="reply-line">${spine}${smallAvatar(i.user)}<span class="reply-name">${escapeHtml(i.user)}</span><span class="reply-used">used</span>${used}</div>`;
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

/** How close a message must follow its author's last one to be drawn under it. */
const GROUP_MS = 5 * 60_000;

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
				Date.parse(m.timestamp) - Date.parse(prev.timestamp) < GROUP_MS;
			prev = m;
			return renderMessage(m, ctx, { grouped });
		})
		.join("");
}

// ---------------------------------------------------------------- modals

/** What a modal input's control needs: its name attributes, whether it takes several values, and the entities its select offers. */
type ControlAt = {
	/** the attributes that name it in the form, and `required` */
	name: string;
	many: boolean;
	entities: Entities;
};

function optionsHtml(
	list: { label: string; value: string; default?: boolean }[],
): string {
	return list
		.map(
			(o) =>
				`<option value="${escapeHtml(o.value)}"${o.default ? " selected" : ""}>${escapeHtml(o.label)}</option>`,
		)
		.join("");
}

/** A select; one that takes a single value starts empty. */
function selectControl({ name, many }: ControlAt, options: string): string {
	return `<select ${name}${many ? " multiple" : ""}>${many ? "" : '<option value=""></option>'}${options}</select>`;
}

/** An entity select: the entities, with its default values chosen. */
function entitySelect(
	input: Component,
	at: ControlAt,
	list: string[],
	prefix: string,
): string {
	const chosen = new Set(
		(input.default_values ?? []).map((v) => at.entities.names?.[v.id]),
	);
	return selectControl(
		at,
		optionsHtml(
			list.map((n) => ({
				label: prefix + n,
				value: n,
				default: chosen.has(n),
			})),
		),
	);
}

/** A radio or checkbox group: one choice per option. */
function choices(
	input: Component,
	{ name }: ControlAt,
	type: "radio" | "checkbox",
): string {
	return `<div class="choices">${(input.options ?? [])
		.map(
			(o) =>
				`<label class="choice"><input type="${type}" ${name} value="${escapeHtml(o.label)}"${o.default ? " checked" : ""}><span>${escapeHtml(o.label)}</span>${o.description ? `<small>${escapeHtml(o.description)}</small>` : ""}</label>`,
		)
		.join("")}</div>`;
}

function textInput(input: Component, { name }: ControlAt): string {
	const max = input.max_length ? ` maxlength="${input.max_length}"` : "";
	const placeholder = escapeHtml(input.placeholder ?? "");
	const value = escapeHtml(String(input.value ?? ""));
	return input.style === 2
		? `<textarea ${name} rows="4"${max} placeholder="${placeholder}">${value}</textarea>`
		: `<input ${name} type="text" value="${value}"${max} placeholder="${placeholder}">`;
}

/**
 * A color picker: a swatch and its #RRGGBB, kept in step; the text is what's sent (empty:
 * no color, for a picker that isn't required).
 */
function colorPicker(input: Component, { name }: ControlAt): string {
	const hex =
		typeof input.default === "number"
			? `#${input.default.toString(16).padStart(6, "0").toUpperCase()}`
			: "";
	return (
		`<div class="color-field"><input type="color" class="color-swatch" value="${hex || "#000000"}" aria-label="Color" ` +
		`oninput="this.nextElementSibling.value=this.value.toUpperCase()">` +
		`<input ${name} type="text" value="${hex}" pattern="#?[0-9a-fA-F]{6}" placeholder="#RRGGBB" ` +
		`oninput="if(/^#?[0-9a-f]{6}$/i.test(this.value))this.previousElementSibling.value='#'+this.value.replace('#','').toLowerCase()"></div>`
	);
}

/** Each kind of modal input's control, by its type (a checkbox is drawn by `field`). */
const CONTROLS: Record<number, (input: Component, at: ControlAt) => string> = {
	[COMPONENT.TEXT_INPUT]: textInput,
	// the step names options by label
	[COMPONENT.STRING_SELECT]: (input, at) =>
		selectControl(
			at,
			optionsHtml(
				(input.options ?? []).map((o) => ({ ...o, value: o.label })),
			),
		),
	[COMPONENT.USER_SELECT]: (input, at) =>
		entitySelect(input, at, at.entities.users, "@"),
	[COMPONENT.ROLE_SELECT]: (input, at) =>
		entitySelect(input, at, at.entities.roles, "@"),
	[COMPONENT.MENTIONABLE_SELECT]: (input, at) =>
		entitySelect(
			input,
			at,
			[...at.entities.users, ...at.entities.roles],
			"@",
		),
	[COMPONENT.CHANNEL_SELECT]: (input, at) =>
		entitySelect(input, at, at.entities.channels, "#"),
	[COMPONENT.FILE_UPLOAD]: (input, { name }) =>
		`<input ${name} type="text" placeholder="file names, comma-separated (the demo uploads empty files)"><div class="field-description">${escapeHtml(
			(input.file_types ?? []).join(", ") || "any file",
		)}</div>`,
	[COMPONENT.RADIO_GROUP]: (input, at) => choices(input, at, "radio"),
	[COMPONENT.CHECKBOX_GROUP]: (input, at) => choices(input, at, "checkbox"),
	[COMPONENT.COLOR_PICKER]: colorPicker,
};

/** A field's label (with a star when it's required) and description. */
function fieldHead(
	label: string | undefined,
	description: string | undefined,
	req: boolean,
): string {
	if (!label) return "";
	return `<div class="field-label">${escapeHtml(label)}${req ? '<span class="req">*</span>' : ""}</div>${
		description
			? `<div class="field-description">${escapeHtml(description)}</div>`
			: ""
	}`;
}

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
	if (input.type === COMPONENT.CHECKBOX) {
		const box = `<label class="choice"><input type="checkbox" ${name}${input.value === true ? " checked" : ""}><span>${escapeHtml(label ?? "")}</span></label>`;
		return `<div class="field"${id}>${description ? `<div class="field-description">${escapeHtml(description)}</div>` : ""}${box}</div>`;
	}
	const draw = CONTROLS[input.type];
	const drawn = draw
		? draw(input, {
				name,
				many: (input.max_values ?? 1) > 1,
				entities,
			})
		: `<div class="unknown">input type ${input.type}</div>`;
	return `<div class="field"${id}>${fieldHead(label, description, req)}${drawn}</div>`;
}

/** A modal as a form; each field's name is its label (or custom_id), as the `submit` step takes. */
export function renderModal(
	modal: { title: string; components: Component[] },
	entities: Entities,
	ctx: RenderContext,
): string {
	const fields = modal.components
		.map((c) =>
			c.type === COMPONENT.ROW
				? (c.components ?? [])
						.map((x) => field(x.label, undefined, x, entities))
						.join("")
				: renderModalPart(c, entities, ctx),
		)
		.join("");
	const head =
		`<div class="modal-head"><div class="modal-title">${escapeHtml(modal.title)}</div>` +
		'<button type="button" class="modal-close" data-act="close-modal">✕</button></div>';
	const foot =
		'<div class="modal-foot">' +
		'<button type="button" class="btn btn-plain" data-act="close-modal">Cancel</button>' +
		'<button type="submit" class="btn btn-primary">Submit</button></div>';
	return `<form class="modal" data-act="submit-modal">${head}<div class="modal-fields">${fields}</div>${foot}</form>`;
}

/** One part of a modal: a text, or a labelled input. */
export function renderModalPart(
	c: Component,
	entities: Entities,
	ctx: RenderContext,
): string {
	if (c.type === COMPONENT.TEXT_DISPLAY) return textDisplay(c, ctx);
	if (c.type === COMPONENT.LABEL && c.component)
		return field(c.label, c.description, c.component, entities);
	return `<div class="unknown">component type ${c.type}</div>`;
}

/**
 * The text of the buttons (and overflow menu items) of a message, by position (for steps
 * that name a button).
 */
export function buttonLabels(m: ViewMessage): string[] {
	return allComponents(m.components).filter(pressable).map(buttonText);
}
