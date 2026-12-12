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
};

/** Entities a modal's selects offer (names; the step sends names). */
export type Entities = {
	users: string[];
	roles: string[];
	channels: string[];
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
		return `<img class="emoji" src="${emojiUrl(e.id, e.animated)}" alt=":${escapeHtml(e.name ?? "")}:">`;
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

function media(url: string, cls: string, alt = ""): string {
	return `<img class="${cls}" src="${escapeHtml(url)}" alt="${escapeHtml(alt)}" loading="lazy" onerror="this.classList.add('broken')">`;
}

function fileCard(name: string, size?: number): string {
	return `<div class="file"><span class="file-icon">📄</span><span class="file-name">${escapeHtml(name)}</span>${size === undefined ? "" : `<span class="file-size">${size} bytes</span>`}</div>`;
}

/** A message's components: action rows (legacy) or a components v2 layout. */
export function renderComponents(
	list: Component[],
	m: ViewMessage,
	ctx: RenderContext,
	index = buttonIndexes(m),
): string {
	return list
		.map((c) => {
			switch (c.type) {
				case COMPONENT.ROW:
					return `<div class="row">${(c.components ?? [])
						.map((x) =>
							x.type === COMPONENT.BUTTON
								? renderButton(x, m, index)
								: renderSelect(x, m, ctx.names),
						)
						.join("")}</div>`;
				case COMPONENT.TEXT_DISPLAY:
					return `<div class="text-display">${renderMarkdown(c.content ?? "", ctx)}</div>`;
				case COMPONENT.SECTION: {
					const acc = c.accessory;
					const side = !acc
						? ""
						: acc.type === COMPONENT.THUMBNAIL
							? media(
									acc.media?.url ?? "",
									"thumbnail",
									acc.description,
								)
							: renderButton(acc, m, index);
					return `<div class="section"><div class="section-texts">${renderComponents(c.components ?? [], m, ctx, index)}</div><div class="accessory">${side}</div></div>`;
				}
				case COMPONENT.THUMBNAIL:
					return media(
						c.media?.url ?? "",
						"thumbnail",
						c.description,
					);
				case COMPONENT.MEDIA_GALLERY:
					return `<div class="gallery n${Math.min((c.items ?? []).length, 4)}">${(
						c.items ?? []
					)
						.map(
							(i) =>
								`<div class="gallery-item${i.spoiler ? " spoiler-media" : ""}">${media(i.media.url, "gallery-img", i.description)}</div>`,
						)
						.join("")}</div>`;
				case COMPONENT.FILE:
					return fileCard(
						(c.file?.url ?? "").replace(/^attachment:\/\//, ""),
					);
				case COMPONENT.SEPARATOR:
					return `<div class="separator${c.divider === false ? "" : " divider"}${c.spacing === 2 ? " large" : ""}"></div>`;
				case COMPONENT.CONTAINER:
					return `<div class="container${c.accent_color == null ? "" : " accent"}${c.spoiler ? " spoiler-container" : ""}"${c.accent_color == null ? "" : ` style="--accent:${color(c.accent_color)}"`}>${renderComponents(c.components ?? [], m, ctx, index)}</div>`;
				default:
					return `<div class="unknown">component type ${c.type}</div>`;
			}
		})
		.join("");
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
	const mentionsMe = m.content.includes(`<@${ctx.me}>`);
	const head = opts.grouped
		? ""
		: `<div class="msg-head"><span class="author${m.author.bot ? " bot" : ""}">${author}</span>${m.author.bot ? '<span class="app-tag">APP</span>' : ""}<span class="time">${escapeHtml(time)}</span></div>`;
	const loading = (m.flags & FLAG.LOADING) !== 0;
	const body = [
		loading
			? `<div class="thinking">${author} is thinking<span class="dots">…</span></div>`
			: "",
		m.content
			? `<div class="content${isJumbo(m.content) ? " jumbo" : ""}">${renderMarkdown(m.content, ctx)}${m.edited ? '<span class="edited">(edited)</span>' : ""}</div>`
			: m.edited && !loading
				? '<span class="edited">(edited)</span>'
				: "",
		...m.embeds.map((e) => renderEmbed(e, ctx)),
		m.components.length
			? `<div class="components${m.flags & FLAG.V2 ? " v2" : ""}">${renderComponents(m.components, m, ctx)}</div>`
			: "",
		...m.attachments.map((a) => fileCard(a.filename, a.size)),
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
	const reply = m.interaction
		? `<div class="interaction-line"><span class="curve"></span>${escapeHtml(m.interaction.user)} used ${m.interaction.name ? `<span class="cmd">/${escapeHtml(m.interaction.name)}</span>` : "a component"}</div>`
		: "";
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
	// Discord offers no reactions or message commands on an ephemeral message
	const tools = m.ephemeralFor
		? ""
		: `<div class="msg-tools"><button data-act="add-reaction" data-msg="${m.id}" title="Add reaction">😀+</button><button data-act="apps" data-msg="${m.id}" title="Apps">Apps</button></div>`;
	return `<div class="${classes}" data-id="${m.id}">${reply}<div class="msg-main">${avatar}<div class="msg-body">${head}${body}</div></div>${tools}</div>`;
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
	const name = `name="${key}" data-type="${input.type}"`;
	const req = input.required !== false && input.type !== COMPONENT.CHECKBOX;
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
	const named = (list: string[], prefix: string) =>
		options(list.map((n) => ({ label: prefix + n, value: n })));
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
			return `<div class="field">${description ? `<div class="field-description">${escapeHtml(description)}</div>` : ""}${control}</div>`;
		default:
			control = `<div class="unknown">input type ${input.type}</div>`;
	}
	return `<div class="field">${head}${control}</div>`;
}

/** A modal as a form; each field's name is its label (or custom_id), as the `submit` step takes. */
export function renderModal(
	modal: { title: string; components: Component[] },
	entities: Entities,
	ctx: RenderContext,
): string {
	const fields = modal.components
		.map((c) => {
			if (c.type === COMPONENT.TEXT_DISPLAY)
				return `<div class="text-display">${renderMarkdown(c.content ?? "", ctx)}</div>`;
			if (c.type === COMPONENT.LABEL && c.component)
				return field(c.label, c.description, c.component, entities);
			if (c.type === COMPONENT.ROW)
				return (c.components ?? [])
					.map((x) => field(x.label, undefined, x, entities))
					.join("");
			return `<div class="unknown">component type ${c.type}</div>`;
		})
		.join("");
	return `<form class="modal" data-act="submit-modal"><div class="modal-head"><div class="modal-title">${escapeHtml(modal.title)}</div><button type="button" class="modal-close" data-act="close-modal">✕</button></div><div class="modal-fields">${fields}</div><div class="modal-foot"><button type="button" class="btn btn-plain" data-act="close-modal">Cancel</button><button type="submit" class="btn btn-primary">Submit</button></div></form>`;
}

/** The text of the buttons of a message, by position (for steps that name a button). */
export function buttonLabels(m: ViewMessage): string[] {
	return allComponents(m.components)
		.filter((c) => c.type === COMPONENT.BUTTON)
		.map(buttonText);
}
