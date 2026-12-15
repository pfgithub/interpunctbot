// A build of the bot from a git ref, for the demo's before/after: a detached worktree per
// commit in a cache directory, its dependencies (linked from this checkout when the
// lockfile is the same, else `npm ci`) and its tsc build. Built once per commit.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** "." is this checkout as it is (built by the caller); anything else is a git ref. */
export const WORKING_TREE = ".";

export function defaultCacheDir(): string {
	return path.join(
		process.env.XDG_CACHE_HOME ?? path.join(os.homedir(), ".cache"),
		"interpunctbot-demo",
	);
}

function git(repo: string, args: string[]): string {
	// stderr is captured: a failure's message carries it
	return execFileSync("git", args, {
		cwd: repo,
		encoding: "utf8",
		stdio: "pipe",
	}).trim();
}

/**
 * Run tsc for the checkout at `root` (with its own typescript): the bot and the features
 * the demo can give it (tsconfig.test-build.json, where the checkout has one).
 */
function build(root: string, log: (s: string) => void): void {
	log(`building ${root}`);
	const withExtras = path.join(root, "tsconfig.test-build.json");
	execFileSync(
		process.execPath,
		[
			path.join(root, "node_modules/typescript/bin/tsc"),
			"-p",
			fs.existsSync(withExtras) ? withExtras : root,
		],
		{ cwd: root, stdio: "inherit" },
	);
}

/**
 * A checkout of `ref`, built, ready for startBot({ root }). Returns its directory and the
 * commit it is.
 */
export function prepareRef(
	repo: string,
	ref: string,
	cacheDir: string,
	log: (s: string) => void,
): { root: string; commit: string } {
	if (ref === WORKING_TREE) {
		build(repo, log);
		return { root: repo, commit: "working tree" };
	}
	let commit: string;
	try {
		commit = git(repo, ["rev-parse", "--verify", `${ref}^{commit}`]);
	} catch {
		throw new Error(`not a commit: ${ref} (try git fetch?)`);
	}
	// checked before any worktree, npm ci or build, which take minutes and disk for nothing
	try {
		git(repo, ["cat-file", "-e", `${commit}:src/edge/main.ts`]);
	} catch {
		throw new Error(
			`${ref} has no edge (src/edge): the demo runs commits from after the edge was added`,
		);
	}
	const root = path.join(cacheDir, commit.slice(0, 12));
	if (!fs.existsSync(path.join(root, "package.json"))) {
		fs.mkdirSync(cacheDir, { recursive: true });
		// a worktree whose directory was deleted is still registered: drop it first
		git(repo, ["worktree", "prune"]);
		log(`git worktree add ${root} (${ref} = ${commit.slice(0, 12)})`);
		git(repo, ["worktree", "add", "--detach", "--force", root, commit]);
	}
	const marker = path.join(root, "built", ".demo-built");
	if (!fs.existsSync(marker)) {
		const modules = path.join(root, "node_modules");
		if (!fs.existsSync(modules)) {
			const lock = (dir: string) =>
				fs.readFileSync(path.join(dir, "package-lock.json"), "utf8");
			if (lock(root) === lock(repo)) {
				log("same package-lock.json: linking node_modules");
				fs.symlinkSync(path.join(repo, "node_modules"), modules, "dir");
			} else {
				log(`npm ci in ${root}`);
				try {
					execFileSync("npm", ["ci"], {
						cwd: root,
						stdio: "inherit",
					});
				} catch (e) {
					// a half-installed node_modules would be taken as done next time
					fs.rmSync(modules, { recursive: true, force: true });
					throw e;
				}
			}
		}
		build(root, log);
		fs.writeFileSync(marker, commit + "\n");
	}
	return { root, commit: commit.slice(0, 12) };
}
