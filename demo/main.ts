// `npm run demo`: the demo server (demo/README.md). Builds the bot (this checkout, or one
// or two git refs in worktrees), starts each against its own fake Discord with a world,
// and serves the UI. Local only: it listens on 127.0.0.1 and talks to nothing else.

import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { DEMO_LATENCY } from "../sim/fake-discord/latency.ts";
import { copyFonts } from "./fonts.ts";
import { serveEditor } from "./editor-server.ts";
import { Demo, listFlows, PLAYGROUND, type SideOptions } from "./server.ts";
import { StringReview } from "./strings.ts";
import { defaultCacheDir, prepareRef, WORKING_TREE } from "./worktree.ts";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const HELP = `npm run demo -- [options]

Runs the real bot against a fake Discord and serves a Discord-like UI to use it in.

  --flow <name>        start with demo/flows/<name>.json (default: no steps)
  --before <ref>       compare two builds side by side: this git ref …
  --after <ref>        … and this one (default: the working tree, ".")
  --rest-ms <ms>       delay of each REST call (default ${DEMO_LATENCY.restMs})
  --gateway-ms <ms>    delay of each gateway event (default ${DEMO_LATENCY.gatewayMs})
  --timer-scale <n>    make the bot's timers of 1 s or more n times shorter
  --test-features      also load the test-only commands (fwtest, fwnew: every component)
  --ux-samples         this checkout twice: as it is on the left, with the UX style
                       guide's samples on the right (plans/ux-style.md)
  --strings            review the bot's user-facing strings: mark them on the page,
                       edit and approve them (npm run strings:review; this checkout
                       only, rebuilt after each edit)
  --port <port>        default 4321
  --cache-dir <dir>    where the worktrees of --before/--after go
                       (default ~/.cache/interpunctbot-demo)
  --editor             only the components editor, without the bots (port 4322
                       unless --port)
  --fonts <page.html>  copy Discord's fonts out of a Discord page you saved (with
                       SingleFile) into demo/fonts/ (git-ignored), then exit

Linux and WSL only.`;

const { values: args } = parseArgs({
	options: {
		flow: { type: "string" },
		before: { type: "string" },
		after: { type: "string" },
		"rest-ms": { type: "string" },
		"gateway-ms": { type: "string" },
		"timer-scale": { type: "string" },
		"test-features": { type: "boolean" },
		"ux-samples": { type: "boolean" },
		strings: { type: "boolean" },
		port: { type: "string" },
		"cache-dir": { type: "string" },
		editor: { type: "boolean" },
		fonts: { type: "string" },
		help: { type: "boolean", short: "h" },
	},
});
if (args.help) {
	console.log(HELP);
	process.exit(0);
}
if (args.fonts !== undefined) {
	const ok = copyFonts(args.fonts);
	process.exit(ok ? 0 : 1);
}
if (args.editor) serveEditor(numberArg(args.port, 4322, "port"));
else await runDemo();

/** A number option's value (`def` when not given); exits on one that isn't a number. */
function numberArg(v: string | undefined, def: number, what: string): number {
	if (v === undefined) return def;
	const n = Number(v);
	if (!Number.isFinite(n) || n < 0) {
		console.error(`--${what}: not a number: ${v}`);
		process.exit(2);
	}
	return n;
}

/** The demo itself: the bots, their fake Discords and the page. */
async function runDemo(): Promise<void> {
	if (process.platform === "win32") {
		console.error("The demo runs on Linux or WSL, not on Windows itself.");
		process.exit(1);
	}
	const flows = listFlows();
	const flowName = args.flow;
	const start =
		flowName === undefined
			? { flow: PLAYGROUND, file: undefined }
			: flows.find(
					(f) => f.file === flowName || f.file === `${flowName}.json`,
				);
	if (!start) {
		console.error(
			`no flow ${flowName} (there are ${flows.map((f) => f.file.replace(/\.json$/, "")).join(", ")})`,
		);
		process.exit(2);
	}

	const log = (s: string) => console.log(`demo: ${s}`);
	const cacheDir = args["cache-dir"] ?? defaultCacheDir();
	const uxSamples = args["ux-samples"] ?? false;
	const comparing = args.before !== undefined || args.after !== undefined;
	if (uxSamples && comparing) {
		console.error(
			"--ux-samples compares this checkout with itself: no --before or --after",
		);
		process.exit(2);
	}
	const reviewing = args.strings ?? false;
	if (reviewing && (comparing || uxSamples)) {
		console.error(
			"--strings reviews this checkout's strings: no --before, --after or --ux-samples",
		);
		process.exit(2);
	}
	const refs: [string, string][] = comparing
		? [
				["before", args.before ?? WORKING_TREE],
				["after", args.after ?? WORKING_TREE],
			]
		: [["bot", WORKING_TREE]];
	const sides: SideOptions[] = [];
	for (const [label, ref] of refs) {
		let prepared: { root: string; commit: string };
		try {
			prepared = prepareRef(REPO, ref, cacheDir, log);
		} catch (e) {
			// a bad ref or a failed build: its message (tsc and npm printed their own output)
			console.error(`demo: ${(e as Error).message}`);
			process.exit(1);
		}
		const { root, commit } = prepared;
		const shown = ref === WORKING_TREE ? commit : `${ref} (${commit})`;
		if (uxSamples) {
			// one build, two bots: the right one is given the samples. Neither is "before"
			// or "after" (both are this checkout), so each is named for what it runs.
			sides.push({ label: "as it is", ref: shown, root });
			sides.push({
				label: "UX samples",
				ref: shown,
				root,
				extraFeatures: ["uxSamples"],
			});
			continue;
		}
		sides.push({ label, ref: shown, root });
	}

	const demo = new Demo({
		sides,
		restMs: numberArg(args["rest-ms"], DEMO_LATENCY.restMs, "rest-ms"),
		gatewayMs: numberArg(
			args["gateway-ms"],
			DEMO_LATENCY.gatewayMs,
			"gateway-ms",
		),
		...(args["timer-scale"]
			? { timerScale: numberArg(args["timer-scale"], 1, "timer-scale") }
			: {}),
		testFeatures: args["test-features"] ?? false,
		...(reviewing ? { strings: new StringReview() } : {}),
	});
	let stopping = false;
	const stop = async () => {
		if (stopping) return;
		stopping = true;
		log("stopping");
		await demo.stop();
		process.exit(0);
	};
	process.on("SIGINT", () => void stop());
	process.on("SIGTERM", () => void stop());

	log(`starting ${sides.map((s) => `${s.label}: ${s.ref}`).join(", ")}`);
	try {
		await demo.start();
		await demo.load(start.flow, start.file);
		const url = await demo.listen(
			numberArg(args.port, 4321, "port"),
			"127.0.0.1",
		);
		log(`open ${url}  (Ctrl+C stops it)`);
	} catch (e) {
		// a bot that didn't start, or the port in use: stop what did start
		console.error(`demo: ${(e as Error).message}`);
		await demo.stop();
		process.exit(1);
	}
}
