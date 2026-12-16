// The demo server: one or two "sides", each a fake Discord with the real bot (a build of
// some commit) connected to it and the same world built in it, and a web UI that shows
// what each fake holds and turns what the user does into flow steps, run on every side.

import { execFile } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer, type WebSocket } from "ws";
import { FakeDiscord, Perm, type RecordedCall } from "../sim/fake-discord.ts";
import {
	startBot,
	type BotProcess,
	type ExtraFeatures,
} from "../sim/start-bot.ts";
import {
	describeStep,
	parseFlow,
	roleOf,
	rows,
	stepKind,
	type Flow,
	type Role,
	type Row,
	type Step,
} from "../sim/flow/format.ts";
import { optionKind } from "../sim/flow/entities.ts";
import { FlowSession, type StepResult } from "../sim/flow/runner.ts";
import { buildSlashOptions, COMMAND } from "../sim/flow/slash.ts";
import { DEFAULT_WORLD } from "../sim/flow/world.ts";
import { MAX_WAIT_MS } from "../sim/fake-discord/waiting.ts";
import { serveStatic } from "./static.ts";
import { StringReview } from "./strings.ts";
import type {
	ClientMessage,
	DemoState,
	FlowInfo,
	LogEntry,
	Move,
	ServerMessage,
	SideState,
	StepOutcome,
} from "./socket-messages.ts";

const DEMO = path.dirname(fileURLToPath(import.meta.url));
const FLOWS_DIR = path.join(DEMO, "flows");
const LOG_MAX = 300;
/** how often the UI gets the state, if it changed */
const PUSH_MS = 200;

export type SideOptions = {
	label: string;
	ref: string;
	/** the checkout to run (built) */
	root: string;
	/** features this side's bot loads beside its own (sim/start-bot.ts) */
	extraFeatures?: ExtraFeatures[];
};

export type DemoOptions = {
	sides: SideOptions[];
	restMs: number;
	gatewayMs: number;
	timerScale?: number;
	/** the test-only commands on every side (fwtest, fwnew: tests/fixtures/features) */
	testFeatures?: boolean;
	/**
	 * the string review (demo/strings.ts): one side, the working tree, rebuilt and played
	 * again after each edit
	 */
	strings?: StringReview;
};

/** How long after an edit the rebuild starts (a few quick edits rebuild once). */
const REBUILD_DELAY_MS = 800;

/** One fake Discord with one bot. */
class Side {
	readonly discord: FakeDiscord;
	bot?: BotProcess;
	session?: FlowSession;
	status: SideState["status"] = "starting";
	error?: string;
	log: LogEntry[] = [];
	results: (StepOutcome | null)[] = [];
	busy = false;
	private outputMark = 0;
	private gatewayMark = 0;

	constructor(
		readonly opts: SideOptions,
		discord: FakeDiscord,
		private onChange: () => void,
	) {
		this.discord = discord;
		discord.on("call", (c: RecordedCall) => {
			this.add("rest", `${c.method} ${c.path} → ${c.status}`);
			if (c.status >= 400)
				this.add(
					"error",
					`${c.route}: ${JSON.stringify(c.body ?? "").slice(0, 200)} → ${c.status}`,
				);
		});
	}

	add(kind: LogEntry["kind"], text: string): void {
		this.log.push({ at: Date.now(), kind, text });
		if (this.log.length > LOG_MAX)
			this.log.splice(0, this.log.length - LOG_MAX);
		this.onChange();
	}

	/** New gateway events and bot output since the last look, into the log. */
	collect(): void {
		const sent = this.discord.gatewaySent;
		for (const p of sent.slice(this.gatewayMark))
			if (p.t && p.t !== "READY") this.add("gateway", `→ bot: ${p.t}`);
		this.gatewayMark = sent.length;
		if (!this.bot) return;
		const out = this.bot.output();
		for (const line of out.slice(this.outputMark).split("\n"))
			if (line.trim()) this.add("bot", line.slice(0, 300));
		this.outputMark = out.length;
		for (const u of this.discord.unhandled.splice(0))
			this.add("error", `the fake has no route ${u.method} ${u.path}`);
		for (const e of this.discord.interactionErrors.splice(0))
			this.add("error", `Discord would refuse ${e.route}: ${e.message}`);
	}

	state(): SideState {
		const base = {
			label: this.opts.label,
			ref: this.opts.ref,
			status: this.status,
			...(this.error ? { error: this.error } : {}),
			log: this.log,
			results: this.results,
			busy: this.busy,
			commands: [...this.discord.registeredCommands.values()],
			...(this.session?.current
				? { current: { ...this.session.current } }
				: {}),
			...(this.session?.gaveUp !== undefined
				? { gaveUp: this.session.gaveUp }
				: {}),
		};
		const s = this.session;
		if (!s?.guild)
			return {
				...base,
				channels: [],
				members: [],
				roles: [],
				emojis: [],
				messages: [],
				names: {},
				modals: {},
				drafts: {},
			};
		const d = this.discord;
		const g = s.guild;
		const users = [...s.users.entries()];
		const key = (name: string) =>
			users.reduce(
				(n, [uname, u]) => n.replaceAll(u.id, `{${uname}.id}`),
				name,
			);
		const channels = [...d.channels.values()].filter(
			(c) => c.guild_id === g.id,
		);
		const ids = new Set(channels.map((c) => c.id));
		return {
			...base,
			guild: { id: g.id, name: g.name },
			channels: channels.map((c) => {
				return {
					id: c.id,
					name: c.name,
					type: c.type,
					...(c.parent_id ? { parentId: c.parent_id } : {}),
					key: key(c.name),
					viewers: users
						.filter(
							([, u]) =>
								(g.permissionsFor(u.id, c) &
									Perm.ViewChannel) !==
								0n,
						)
						.map(([n]) => n),
				};
			}),
			members: users.map(([name, u]) => ({
				id: u.id,
				name,
				owner: u.id === g.ownerId,
				...(g.members.has(u.id) ? {} : { left: true }),
				roles: (g.members.get(u.id)?.roles ?? []).map(
					(r) => g.roles.find((x) => x.id === r)?.name ?? r,
				),
			})),
			roles: g.roles.map((r) => ({ id: r.id, name: r.name })),
			emojis: g.emojis.map((e) => ({ id: e.id, name: e.name })),
			messages: [...d.messages.values()]
				.filter((m) => ids.has(m.channel_id) && !m.deleted)
				.sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1))
				.map((m) => s.view(m)),
			names: s.names(),
			modals: Object.fromEntries(
				[...s.modals.entries()].map(([u, m]) => [u, m.data]),
			),
			drafts: s.drafts(),
		};
	}
}

function outcome(r: StepResult, calls: number): StepOutcome {
	return {
		ok: r.ok,
		...(r.error ? { error: r.error } : {}),
		...(r.timedOut ? { timedOut: true } : {}),
		ms: r.ms,
		calls,
	};
}

type FlowFile = FlowInfo & { flow: Flow };

/** One flow file, parsed; undefined (and said on the console) if it doesn't parse. */
function readFlow(file: string): FlowFile | undefined {
	let flow: Flow;
	try {
		flow = parseFlow(
			JSON.parse(fs.readFileSync(path.join(FLOWS_DIR, file), "utf8")),
			file,
		);
	} catch (e) {
		// a file saved half-edited while the demo runs: leave it out of the list
		console.error(`demo: skipping ${file}: ${(e as Error).message}`);
		return undefined;
	}
	return {
		file,
		name: flow.name,
		...(flow.description ? { description: flow.description } : {}),
		flow,
	};
}

/**
 * The flows in demo/flows/, as the demo lists them on every state it sends: a file is
 * read again only when it changed (its modification time), so a flow edited while the
 * demo runs shows up without reading every file each time.
 */
class FlowFiles {
	private readonly read = new Map<
		string,
		{ mtimeMs: number; flow: FlowFile | undefined }
	>();

	list(): FlowFile[] {
		const files = fs
			.readdirSync(FLOWS_DIR)
			.filter((f) => f.endsWith(".json"))
			.sort();
		for (const known of this.read.keys())
			if (!files.includes(known)) this.read.delete(known);
		return files.flatMap((file) => {
			const { mtimeMs } = fs.statSync(path.join(FLOWS_DIR, file));
			let seen = this.read.get(file);
			if (seen?.mtimeMs !== mtimeMs) {
				seen = { mtimeMs, flow: readFlow(file) };
				this.read.set(file, seen);
			}
			return seen.flow ? [seen.flow] : [];
		});
	}
}

/** The flows in demo/flows/, read now. */
export function listFlows(): FlowFile[] {
	return new FlowFiles().list();
}

/** No steps: the default world, to use the server as any of its users. */
export const PLAYGROUND: Flow = { name: "Playground (no steps)", steps: [] };

export class Demo {
	readonly sides: Side[] = [];
	private flow: Flow = PLAYGROUND;
	private readonly flowFiles = new FlowFiles();
	/** the flow's rows: a story's pair is played left side, then right */
	private rows: Row[] = [];
	private flowFile?: string;
	/** one side's step each: a row's before steps (left side) first, then its after steps */
	private moves: Move[] = [];
	private position = 0;
	private running = false;
	private seeking?: number;
	private recorded: Step[] = [];
	private queue: Promise<unknown> = Promise.resolve();
	private clients = new Set<WebSocket>();
	private dirty = true;
	private timer?: NodeJS.Timeout;
	private server?: http.Server;
	private latency: { restMs: number; gatewayMs: number };

	constructor(readonly opts: DemoOptions) {
		this.latency = { restMs: opts.restMs, gatewayMs: opts.gatewayMs };
	}

	/** Start each side's fake Discord and bot. */
	async start(): Promise<void> {
		const started = await Promise.allSettled(
			this.opts.sides.map(async (o) => {
				const discord = await FakeDiscord.start();
				discord.latency.set(this.latency);
				const side = new Side(o, discord, () => (this.dirty = true));
				this.sides.push(side);
				try {
					side.bot = await startBot(discord, this.botOptions(o));
					side.status = "ready";
				} catch (e) {
					side.status = "error";
					side.error = (e as Error).message;
					throw e;
				}
			}),
		);
		// every side has settled, so stop() reaches each one that did start
		const failed = started.find((r) => r.status === "rejected");
		if (failed) throw failed.reason;
		// sides in the order given, whatever order they started in
		this.sides.sort(
			(a, b) =>
				this.opts.sides.indexOf(a.opts) -
				this.opts.sides.indexOf(b.opts),
		);
		this.timer = setInterval(() => this.push(), PUSH_MS);
	}

	private botOptions(o: SideOptions): Parameters<typeof startBot>[1] {
		return {
			root: o.root,
			...(this.opts.timerScale
				? { timerScale: this.opts.timerScale }
				: {}),
			extraFeatures: [
				...(this.opts.testFeatures ? ["test" as const] : []),
				...(o.extraFeatures ?? []),
			],
		};
	}

	private rebuildTimer?: NodeJS.Timeout;
	private rebuilding?: Promise<void>;

	/** The string review's state, to every page. */
	private pushStrings(): void {
		const strings = this.opts.strings;
		if (!strings) return;
		const text = JSON.stringify({
			type: "strings",
			strings: strings.state(),
		});
		for (const c of this.clients) c.send(text);
	}

	/** Rebuild the bot soon (after the edits that come right after this one). */
	private scheduleRebuild(): void {
		clearTimeout(this.rebuildTimer);
		this.rebuildTimer = setTimeout(() => {
			// one at a time: an edit during a rebuild waits for it, then rebuilds again
			this.rebuilding = (this.rebuilding ?? Promise.resolve())
				.then(() => this.rebuild())
				.catch(() => {});
		}, REBUILD_DELAY_MS);
	}

	/**
	 * Build the working tree, restart every side's bot, and play the flow again to where it
	 * was, with what was done by hand after it: the page shows the edited strings in place.
	 */
	private async rebuild(): Promise<void> {
		const strings = this.opts.strings!;
		strings.build = "building";
		delete strings.error;
		this.pushStrings();
		const root = this.sides[0]!.opts.root;
		const withExtras = path.join(root, "tsconfig.test-build.json");
		try {
			await new Promise<void>((resolve, reject) =>
				execFile(
					process.execPath,
					[
						path.join(root, "node_modules/typescript/bin/tsc"),
						"-p",
						fs.existsSync(withExtras) ? withExtras : root,
					],
					{ cwd: root },
					(e, stdout) =>
						e
							? reject(new Error(stdout.trim() || e.message))
							: resolve(),
				),
			);
			await this.enqueue(async () => {
				for (const side of this.sides) {
					side.add(
						"step",
						"restarting the bot with the edited strings",
					);
					await side.bot?.stop();
					side.bot = await startBot(
						side.discord,
						this.botOptions(side.opts),
					);
				}
			});
			strings.reload();
			strings.built();
			const at = this.position;
			const recorded = this.recorded;
			await this.load(this.flow, this.flowFile);
			while (this.position < at) if (!(await this.next())) break;
			for (const step of recorded) await this.act(step);
			strings.build = "built";
		} catch (e) {
			strings.build = "failed";
			strings.error = `rebuild failed: ${(e as Error).message}`;
		}
		this.pushStrings();
		this.dirty = true;
	}

	private async onStrings(
		m: Extract<ClientMessage, { type: `strings-${string}` }>,
	): Promise<void> {
		const strings = this.opts.strings;
		if (!strings) return;
		delete strings.error;
		try {
			switch (m.type) {
				case "strings-save":
					if (await strings.save(m.id, m.text, m.approve))
						this.scheduleRebuild();
					break;
				case "strings-approve":
					strings.approve(m.ids);
					break;
			}
		} catch (e) {
			strings.error = (e as Error).message;
		}
		this.pushStrings();
	}

	async stop(): Promise<void> {
		clearInterval(this.timer);
		clearTimeout(this.rebuildTimer);
		for (const c of this.clients) c.terminate();
		this.server?.close();
		await Promise.all(
			this.sides.map(async (s) => {
				await s.bot?.stop();
				await s.discord.stop();
			}),
		);
	}

	/** Run `fn` after everything queued before it (one action at a time). */
	private enqueue<T>(fn: () => Promise<T>): Promise<T> {
		const next = this.queue.then(fn, fn);
		this.queue = next.catch(() => {});
		return next;
	}

	/** A new world on every side for `flow`, at its first step. */
	load(flow: Flow, file?: string): Promise<void> {
		return this.enqueue(async () => {
			this.flow = flow;
			this.rows = rows(flow);
			this.flowFile = file;
			// a row: the left side's steps, then the right side's
			this.moves = this.rows.flatMap((r, row) =>
				this.sides.flatMap((_, side) =>
					r[this.role(side)].map((_, index) => ({
						row,
						side,
						index,
					})),
				),
			);
			this.position = 0;
			this.running = false;
			this.recorded = [];
			await Promise.all(
				this.sides.map(async (side, i) => {
					side.results = this.rows.map(() => null);
					side.session = new FlowSession(
						side.discord,
						flow.world ?? DEFAULT_WORLD,
					);
					side.add("step", `new world for "${flow.name}"`);
					const setup = await side.session.start(this.role(i));
					for (const r of setup)
						side.add(
							r.ok ? "step" : "error",
							`setup: ${r.text}${r.ok ? "" : ` failed: ${r.error}`}`,
						);
				}),
			);
			this.dirty = true;
		});
	}

	/**
	 * Which path a side plays in a user story: with two sides the left one is "before";
	 * a single side plays "after".
	 */
	private role(i: number): Role {
		return roleOf(i, this.sides.length);
	}

	/**
	 * Run a step on every side (or one), at the same time; `step` may be a function giving
	 * each side's (none: the side waits).
	 */
	private async runEverywhere(
		step: Step | ((role: Role) => Step | undefined),
		only?: number,
	): Promise<(StepOutcome | undefined)[]> {
		return Promise.all(
			this.sides.map(async (side, i) => {
				if (only !== undefined && only !== i) return undefined;
				if (!side.session) return undefined;
				const s =
					typeof step === "function" ? step(this.role(i)) : step;
				if (!s) return undefined;
				side.busy = true;
				this.dirty = true;
				const mark = side.discord.mark();
				side.add("step", describeStep(s));
				const r = await side.session.run(s);
				side.busy = false;
				const calls = side.discord.calls.length - mark;
				if (!r.ok) side.add("error", `${r.text}: ${r.error}`);
				else if (r.timedOut)
					side.add(
						"error",
						`${r.text}: the bot was still busy after ${MAX_WAIT_MS / 1000} s`,
					);
				this.dirty = true;
				return outcome(r, calls);
			}),
		);
	}

	/** The next move of the flow (one side's step). False at the end or if it failed. */
	next(): Promise<boolean> {
		return this.enqueue(async () => {
			const move = this.moves[this.position];
			if (!move) return false;
			this.position++;
			this.running = true;
			this.dirty = true;
			try {
				const step =
					this.rows[move.row]![this.role(move.side)][move.index]!;
				const [o] = (await this.runEverywhere(step, move.side)).filter(
					(x) => x,
				);
				if (o) this.sides[move.side]!.results[move.row] = o;
				return !o || o.ok;
			} finally {
				this.running = false;
				this.dirty = true;
			}
		});
	}

	/**
	 * Go to move `to` without animations: from a new world when it is behind the flow's
	 * position or steps were done by hand, then the moves up to it. Stops at a failed move.
	 */
	async seek(to: number): Promise<void> {
		const target = Math.max(0, Math.min(to, this.moves.length));
		this.seeking = target;
		this.dirty = true;
		try {
			if (target < this.position || this.recorded.length)
				await this.load(this.flow, this.flowFile);
			while (this.position < target && this.seeking === target)
				if (!(await this.next())) break;
		} finally {
			if (this.seeking === target) this.seeking = undefined;
			this.dirty = true;
		}
	}

	/** A user's action from the UI: a step on every side (or one). */
	act(step: Step, side?: number): Promise<void> {
		stepKind(step);
		return this.enqueue(async () => {
			this.recorded.push(step);
			// acting by hand leaves the flow: what a draft step typed is the user's now
			for (const s of this.sides) {
				s.session?.chatDrafts.clear();
				s.session?.formDrafts.clear();
			}
			await this.runEverywhere(step, side);
		});
	}

	private async autocomplete(
		m: Extract<ClientMessage, { type: "autocomplete" }>,
	): Promise<ServerMessage> {
		const side = this.sides[m.side];
		const s = side?.session;
		if (!side || !s) return { type: "autocomplete", id: m.id, choices: [] };
		try {
			const cmd = s.command(m.command, COMMAND.SLASH);
			const options = buildSlashOptions(
				cmd,
				m.path,
				m.options,
				(type, v) => s.entity(optionKind(type), v),
				m.focused,
			);
			const ix = side.discord.autocomplete(
				s.channel(m.in),
				s.user(m.as),
				m.command,
				options,
			);
			const r = (await side.discord.waitForInteractionResponse(ix, {
				timeout: 3000,
			})) as {
				data?: { choices?: { name: string; value: string | number }[] };
			};
			return {
				type: "autocomplete",
				id: m.id,
				choices: r.data?.choices ?? [],
			};
		} catch (e) {
			return {
				type: "autocomplete",
				id: m.id,
				choices: [],
				error: (e as Error).message,
			};
		}
	}

	state(): DemoState {
		return {
			sides: this.sides.map((s) => s.state()),
			users: (this.flow.world?.users ?? DEFAULT_WORLD.users).map(
				(u) => u.name,
			),
			flows: this.flowFiles.list().map(({ flow: _f, ...info }) => info),
			flow: {
				...(this.flowFile ? { file: this.flowFile } : {}),
				name: this.flow.name,
				...(this.flow.description
					? { description: this.flow.description }
					: {}),
				rows: this.rows.map((r) => {
					const view = (step: Step) => ({
						text: describeStep(step),
						kind: stepKind(step),
						step,
						...(step.note ? { note: step.note } : {}),
					});
					return {
						shared: r.shared,
						...(r.note ? { note: r.note } : {}),
						before: r.before.map(view),
						after: r.after.map(view),
					};
				}),
				moves: this.moves.length,
				ran: this.position,
				...(this.moves[this.position]
					? { next: this.moves[this.position] }
					: {}),
				running: this.running,
				...(this.seeking !== undefined
					? { seeking: this.seeking }
					: {}),
			},
			latency: this.latency,
			recorded: this.recorded,
			world: this.flow.world ?? DEFAULT_WORLD,
		};
	}

	private push(): void {
		for (const s of this.sides) s.collect();
		if (!this.dirty || this.clients.size === 0) return;
		this.dirty = false;
		const text = JSON.stringify({ type: "state", state: this.state() });
		for (const c of this.clients) c.send(text);
	}

	private async onMessage(ws: WebSocket, m: ClientMessage): Promise<void> {
		switch (m.type) {
			case "step":
				await this.act(m.step, m.side);
				break;
			case "flow": {
				this.seeking = undefined;
				// "" is the playground
				const found = this.flowFiles
					.list()
					.find((f) => f.file === m.file);
				if (found) await this.load(found.flow, found.file);
				else if (m.file === "") await this.load(PLAYGROUND);
				break;
			}
			case "reset":
				this.seeking = undefined;
				await this.load(this.flow, this.flowFile);
				break;
			case "seek":
				await this.seek(m.to);
				break;
			case "next":
				await this.next();
				break;
			case "latency":
				this.latency = { restMs: m.restMs, gatewayMs: m.gatewayMs };
				for (const s of this.sides) s.discord.latency.set(this.latency);
				break;
			case "autocomplete":
				ws.send(JSON.stringify(await this.autocomplete(m)));
				return;
			case "dismiss":
				for (const s of this.sides) s.session?.dismiss(m.as);
				break;
			case "strings-save":
			case "strings-approve":
				await this.onStrings(m);
				return;
		}
		this.dirty = true;
	}

	/** Serve the UI and the WebSocket. */
	listen(port: number, host: string): Promise<string> {
		const server = http.createServer((req, res) => serveStatic(req, res));
		const wss = new WebSocketServer({ server, path: "/ws" });
		wss.on("connection", (ws) => {
			this.clients.add(ws);
			ws.on("close", () => this.clients.delete(ws));
			ws.on("message", (raw) => {
				let m: ClientMessage;
				try {
					m = JSON.parse((raw as Buffer).toString()) as ClientMessage;
				} catch {
					return;
				}
				this.onMessage(ws, m).catch((e: unknown) => {
					for (const s of this.sides)
						s.add(
							"error",
							e instanceof Error ? e.message : String(e),
						);
				});
			});
			ws.send(JSON.stringify({ type: "state", state: this.state() }));
			if (this.opts.strings)
				ws.send(
					JSON.stringify({
						type: "strings",
						strings: this.opts.strings.state(),
					}),
				);
		});
		this.server = server;
		return new Promise((resolve, reject) => {
			// the WebSocketServer re-emits the HTTP server's errors (EADDRINUSE)
			wss.once("error", reject);
			server.listen(port, host, () => resolve(`http://${host}:${port}/`));
		});
	}
}
