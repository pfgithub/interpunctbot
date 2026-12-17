// The website's pages as the string review draws them (a "website" context: src/bot/site/record.ts
// recorded them): its Markdown, which has HTML in it, drawn as the website draws it, near
// enough to read each string where it stands; and its sidebar.

import { escapeHtml } from "../markdown.ts";

/** A page's Markdown, HTML and all, as HTML: headings, lists, tables, paragraphs. */
export function sitePageHtml(markdown: string): string {
	return markdown
		.split(/\n{2,}/)
		.map((block) => blockHtml(block.replace(/^\n+|\n+$/g, "")))
		.join("");
}

function blockHtml(block: string): string {
	if (!block) return "";
	if (/^</.test(stripped(block))) return block;
	const heading = /^(#{1,3}) (.*)$/.exec(block);
	if (heading && !block.includes("\n"))
		return `<h${heading[1]!.length + 1}>${inlineHtml(heading[2]!)}</h${heading[1]!.length + 1}>`;
	const lines = block.split("\n");
	if (lines.every((l) => stripped(l).startsWith("|")))
		return tableHtml(lines);
	if (lines.every((l) => /^\s*([-*]|\d+\.) /.test(stripped(l))))
		return `<ul>${lines
			.map((l) => {
				const depth = /^\s*/.exec(l)![0].length;
				return `<li style="margin-left:${depth * 8}px">${inlineHtml(l.replace(/^(\s*)([-*]|\d+\.) /, "$1"))}</li>`;
			})
			.join("")}</ul>`;
	return `<p>${lines
		.map((l) => inlineHtml(l.replace(/\s*\\$|\s{2,}$/, "")))
		.join("<br>")}</p>`;
}

function tableHtml(lines: string[]): string {
	const cells = (l: string) =>
		l
			.trim()
			.replace(/^\||\|$/g, "")
			.split(/(?<!\\)\|/)
			.map((c) => inlineHtml(c.trim().replace(/\\\|/g, "|")));
	const [head, , ...rows] = lines;
	return `<table><tr>${cells(head!)
		.map((c) => `<th>${c}</th>`)
		.join("")}</tr>${rows
		.map(
			(r) =>
				`<tr>${cells(r)
					.map((c) => `<td>${c}</td>`)
					.join("")}</tr>`,
		)
		.join("")}</table>`;
}

/** Inline Markdown: code, bold, italics, links; HTML as it is. */
function inlineHtml(text: string): string {
	return text
		.replace(/`([^`]+)`/g, (_, c: string) => `<code>${c}</code>`)
		.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
		.replace(/(?<![\w*])\*([^*\s][^*]*)\*(?![\w*])/g, "<em>$1</em>")
		.replace(
			/\[([^\]]+)\]\(([^)\s]+)\)/g,
			(_, t: string, u: string) => `<a href="${escapeHtml(u)}">${t}</a>`,
		);
}

/** `s` without the string review's marks (marks.ts), to see what a line starts with. */
const stripped = (s: string) => s.replace(/[\uE010-\uE012\uE020-\uE029]/g, "");

type SidebarItem = { label: string; link: string; children?: SidebarItem[] };
type SidebarGroup = { title?: string; items: SidebarItem[] };

/** The website's sidebar (sidebar.json). */
export function sidebarHtml(groups: unknown): string {
	const item = (i: SidebarItem): string =>
		`<li><a>${escapeHtml(i.label)}</a>${i.children?.length ? `<ul>${i.children.map(item).join("")}</ul>` : ""}</li>`;
	return (Array.isArray(groups) ? (groups as SidebarGroup[]) : [])
		.map(
			(g) =>
				`${g.title ? `<div class="site-side-title">${escapeHtml(g.title)}</div>` : ""}<ul>${g.items.map(item).join("")}</ul>`,
		)
		.join("");
}
