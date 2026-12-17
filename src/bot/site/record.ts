// The string review's recording of the website (plans/string-review.md): while
// env.stringsRecordDir is set, --gen-docs writes each catalog entry's text marked (START,
// the entry's number as DIGITS, SEP, its text, END: characters that the page's escaping,
// Markdown and JSON leave as they are), then reads each file it wrote back: each marked
// text is its entry again (its key, what its function was given, its text as the code gave
// it) with the text the page shows, and the file's texts, unmarked, go to
// <dir>/site.jsonl with their trees.

import { promises as fs } from "fs";
import path from "path";
import { setRenderOptions, setDocsRenderOptions } from "../framework/markup";
import { render, type EntryNode, type TextNode } from "../framework/text-tree";

const START = "\uE010",
	SEP = "\uE011",
	END = "\uE012";
/** 0–9 */
const DIGIT0 = 0xe020;
const MARKS = /[\uE010-\uE012\uE020-\uE029]/g;

const OPEN_MARK = "\uE010[\uE020-\uE029]+\uE011";

/**
 * Marked Markdown with the marks that open a line put after what makes it a heading, a
 * list item or a quote, so it is drawn as it is without them.
 */
export function marksAfterLineStarts(markdown: string): string {
	return markdown.replace(
		new RegExp(`^((?:${OPEN_MARK})+)(#{1,3} |[-*] |> |\\d+\\. )`, "gm"),
		"$2$1",
	);
}

/**
 * Marked `text` as its text without marks (for code that reads it, such as a command's
 * words), and what to put around what is made of it: the marks that opened and closed it.
 */
export function peelMarks(text: string): {
	open: string;
	text: string;
	close: string;
} {
	const open = new RegExp(`^(?:${OPEN_MARK})*`).exec(text)![0];
	const close = new RegExp(`${END}*$`).exec(text.slice(open.length))![0];
	return { open, text: withoutMarks(text), close };
}

/** `text` without the recording's marks. */
export function withoutMarks(text: string): string {
	return text.replace(MARKS, "");
}

/** A text's tree at its place in a recorded file: `["title"]`, `["sidebar", 1, "items", 0, "label"]`. */
type PlacedTree = { path: (string | number)[]; tree: TextNode };

/** A page of the website, or another file it is built from, as the string review draws it. */
export type SiteFile = {
	/** where it is, under the website's generated files */
	file: string;
	title: string;
	description: string;
	/** the page's Markdown and HTML */
	body: string;
	/** the sidebar's groups (sidebar.json) */
	sidebar?: unknown;
};

/**
 * Mark the texts of the catalogs' entries from now on; the function returned records
 * what was written to `outDir` into `recordDir`, then takes the marks out of its files and
 * renders as before, so the website and what renders after are as a build without recording.
 */
export function startSiteRecording(
	recordDir: string,
): (outDir: string) => Promise<void> {
	const entries: EntryNode[] = [];
	const options = {
		entry: {
			open: (node: EntryNode) => {
				entries.push(node);
				return (
					START +
					[...String(entries.length - 1)]
						.map((d) => String.fromCharCode(DIGIT0 + Number(d)))
						.join("") +
					SEP
				);
			},
			close: END,
		},
	};
	const was = setRenderOptions(options);
	const docsWas = setDocsRenderOptions(options);
	return async (outDir) => {
		const generated = path.join(outDir, "src/generated");
		const records: { website: SiteFile; trees: PlacedTree[] }[] = [];
		for (const file of await filesIn(path.join(generated, "pages")))
			records.push(
				placed(
					pageOf(
						path.relative(generated, file),
						await fs.readFile(file, "utf-8"),
					),
					entries,
				),
			);
		records.push(
			placed(
				{
					file: "sidebar.json",
					title: "",
					description: "",
					body: "",
					sidebar: JSON.parse(
						await fs.readFile(
							path.join(generated, "sidebar.json"),
							"utf-8",
						),
					) as unknown,
				},
				entries,
			),
			placed(
				{
					file: "topgg.md",
					title: "",
					description: "",
					body: await fs.readFile(
						path.join(generated, "topgg.md"),
						"utf-8",
					),
				},
				entries,
			),
		);
		await fs.mkdir(recordDir, { recursive: true });
		await fs.writeFile(
			path.join(recordDir, "site.jsonl"),
			records.map((r) => JSON.stringify(r) + "\n").join(""),
		);
		setRenderOptions(was);
		setDocsRenderOptions(docsWas);
		for (const file of await filesIn(outDir)) {
			if (!/\.(md|json|html|txt)$/.test(file)) continue;
			const text = await fs.readFile(file, "utf-8");
			if (text.includes(START))
				await fs.writeFile(file, withoutMarks(text));
		}
	};
}

/** Every file under `dir`, in order. */
async function filesIn(dir: string): Promise<string[]> {
	const out: string[] = [];
	for (const e of await fs.readdir(dir, { withFileTypes: true })) {
		const full = path.join(dir, e.name);
		if (e.isDirectory()) out.push(...(await filesIn(full)));
		else out.push(full);
	}
	return out.sort();
}

/** A generated page: its frontmatter's title and description, and the rest. */
function pageOf(file: string, text: string): SiteFile {
	const front = /^---\n([\s\S]*?)\n---\n/.exec(text);
	const field = (name: string) => {
		const line = new RegExp(`^${name}: (.*)$`, "m").exec(front?.[1] ?? "");
		return line ? (JSON.parse(line[1]!) as string) : "";
	};
	return {
		file,
		title: field("title"),
		description: field("description"),
		body: (front ? text.slice(front[0].length) : text)
			// the generated-file comment under the frontmatter
			.replace(/^\s*<!--[\s\S]*?-->\s*/, ""),
	};
}

/** `file` without its marks, and the tree of each text in it that had any. */
function placed(
	file: SiteFile,
	entries: readonly EntryNode[],
): { website: SiteFile; trees: PlacedTree[] } {
	const trees: PlacedTree[] = [];
	const walk = (v: unknown, at: (string | number)[]): unknown => {
		if (typeof v === "string") {
			if (!v.includes(START)) return v;
			trees.push({ path: at, tree: treeOf(v, entries) });
			return withoutMarks(v);
		}
		if (Array.isArray(v)) return v.map((x, i) => walk(x, [...at, i]));
		if (typeof v === "object" && v != null)
			return Object.fromEntries(
				Object.entries(v).map(([k, x]) => [k, walk(x, [...at, k])]),
			);
		return v;
	};
	return { website: walk(file, []) as SiteFile, trees };
}

/**
 * Marked `text` as a tree: each marked part its entry's text as the code gave it, made
 * into the part (a `rendered` node, `shown` the part with the entries in it).
 */
function treeOf(text: string, entries: readonly EntryNode[]): TextNode {
	let i = 0;
	const parse = (): TextNode[] => {
		const nodes: TextNode[] = [];
		let s = "";
		const flush = () => {
			if (s) nodes.push({ k: "str", s });
			s = "";
		};
		while (i < text.length) {
			const c = text[i]!;
			if (c === END) {
				i++;
				break;
			}
			if (c !== START) {
				s += c;
				i++;
				continue;
			}
			let n = "";
			let j = i + 1;
			for (; j < text.length; j++) {
				const d = text.charCodeAt(j) - DIGIT0;
				if (d >= 0 && d <= 9) n += String(d);
				else break;
			}
			const marked =
				n && text[j] === SEP ? entries[Number(n)] : undefined;
			// a value it was given can be text that was marked (a string, not a tree)
			const entry =
				marked &&
				(JSON.parse(withoutMarks(JSON.stringify(marked))) as EntryNode);
			if (!entry) {
				// not a whole mark: none of it is text
				i = j;
				continue;
			}
			flush();
			i = j + 1;
			const inner = parse();
			const shown: TextNode = {
				k: "entry",
				key: entry.key,
				...(entry.args && { args: entry.args }),
				...(entry.items && { items: entry.items }),
				node:
					inner.length === 1 ? inner[0]! : { k: "seq", nodes: inner },
			};
			// the entry as its code gave it, made into what the page shows: the review
			// shows the page's text until the entry's code is edited
			nodes.push({ k: "rendered", node: entry, s: render(shown), shown });
		}
		flush();
		return nodes;
	};
	const nodes: TextNode[] = [];
	// an END without its START (cut off) ends nothing
	while (i < text.length) nodes.push(...parse());
	return nodes.length === 1 ? nodes[0]! : { k: "seq", nodes };
}
