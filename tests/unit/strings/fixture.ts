// A small repository with a catalog (src/bot/catalogs.ts and one area's strings.en.ts),
// for the tests of scripts/strings/.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const STRINGS_FILE = "src/bot/features/x/strings.en.ts";

/** A new folder with a catalogs file and `strings` as area `x`'s strings file. */
export function catalogRepo(strings: string): string {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "interpunct-strings-"));
	fs.mkdirSync(path.join(root, "src/bot/features/x"), { recursive: true });
	fs.writeFileSync(
		path.join(root, "src/bot/catalogs.ts"),
		`import { stringsEn as x } from "./features/x";\nexport const en = { x };\n`,
	);
	fs.writeFileSync(path.join(root, STRINGS_FILE), strings);
	return root;
}

export function readStrings(root: string): string {
	return fs.readFileSync(path.join(root, STRINGS_FILE), "utf8");
}
