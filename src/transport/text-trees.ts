// The string review's recording (plans/string-review.md, env.stringsRecordDir): the trees
// of the texts in a request to Discord (src/lib/text-trees.ts) are appended to
// <dir>/trees-<pid>.jsonl under an id, and the request carries the id in a header
// (TREES_HEADER), which the fake Discord records with what it was sent.

import fs from "node:fs";
import path from "node:path";
import { env } from "../env";
import { treesIn } from "../lib/text-trees";

export const TREES_HEADER = "x-interpunct-text-trees";

let count = 0;

/** The header that names the trees of `body`'s texts, recorded; none when not recording. */
export function recordTrees(body: unknown): Record<string, string> {
	const dir = env.stringsRecordDir;
	if (dir === undefined || body === undefined) return {};
	const trees = treesIn(body);
	if (!trees.length) return {};
	const id = `${process.pid}-${++count}`;
	fs.mkdirSync(dir, { recursive: true });
	fs.appendFileSync(
		path.join(dir, `trees-${process.pid}.jsonl`),
		JSON.stringify({ id, trees }) + "\n",
	);
	return { [TREES_HEADER]: id };
}
