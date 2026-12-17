// The string review's recording (plans/string-review.md, env.stringsRecordDir): the trees
// of the texts in a request to Discord (src/lib/text-trees.ts) are appended to
// <dir>/trees-<pid>.jsonl under an id, and the request carries the id in a header
// (TREES_HEADER), which the fake Discord records with what it was sent.

import fs from "node:fs";
import path from "node:path";
import { env } from "../env";
import { treesIn, type PlacedTree } from "../lib/text-trees";

const TREES_HEADER = "x-interpunct-text-trees";

let count = 0;

/** Append `trees` under `id` to this process's trees file. */
function write(dir: string, id: string, trees: PlacedTree[]): void {
	fs.mkdirSync(dir, { recursive: true });
	fs.appendFileSync(
		path.join(dir, `trees-${process.pid}.jsonl`),
		JSON.stringify({ id, trees }) + "\n",
	);
}

/**
 * The header that names the trees of `body`'s texts, of the audit log reason the request
 * carries (`request`'s `reason` field, at the path `["auditLogReason"]`) and of its text
 * files' texts (at `["files", n, "text"]`), recorded; none when not recording.
 */
export function recordTrees(
	body: unknown,
	request?: object,
): Record<string, string> {
	const dir = env.stringsRecordDir;
	if (dir === undefined) return {};
	const trees = body === undefined ? [] : treesIn(body);
	const reason =
		request &&
		treesIn(request).find(
			(t) => t.path.length === 1 && t.path[0] === "reason",
		);
	if (reason) trees.push({ path: ["auditLogReason"], tree: reason.tree });
	// a text file's text, at ["files", n, "text"] (src/bot/framework/message.ts wireFiles)
	const files = request && "files" in request ? request.files : undefined;
	if (files) trees.push(...under(treesIn(files), "files"));
	if (!trees.length) return {};
	const id = `${process.pid}-${++count}`;
	write(dir, id, trees);
	return { [TREES_HEADER]: id };
}

/** `trees` with `field` before each path. */
const under = (trees: PlacedTree[], field: string): PlacedTree[] =>
	trees.map((t) => ({ ...t, path: [field, ...t.path] }));

/**
 * Record the tree of the bot's status, named `name`: it goes over the gateway, where no
 * header can name it, so its trees are named by its text, as the fake Discord names them
 * (sim/fake-discord/record.ts presenceTreesId).
 */
export function recordStatusTree(name: string, tree: unknown): void {
	const dir = env.stringsRecordDir;
	if (dir !== undefined)
		write(dir, `presence:${name}`, [{ path: ["name"], tree }]);
}
