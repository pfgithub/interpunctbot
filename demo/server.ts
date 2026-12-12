// The demo server: one or two "sides", each a fake Discord with the real bot (a build of
// some commit) connected to it and the same world built in it, and a web UI that shows
// what each fake holds and turns what the user does into flow steps, run on every side.

import fs from "node:fs";
import http from "node:http";
import { stripTypeScriptTypes } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer, type WebSocket } from "ws";
import {
	FakeDiscord,
	Perm,
	type RecordedCall,
} from "../tests/harness/fake-discord.ts";
import { startBot, type BotProcess } from "../tests/harness/start-bot.ts";
import {
	beats,
	describeStep,
	parseFlow,
	stepKind,
	type Beat,
	type Flow,
	type Role,
	type Step,
} from "./flow/flow.ts";
import {
	DEFAULT_WORLD,
	FlowSession,
	optionKind,
	type StepResult,
} from "./flow/runner.ts";
import { buildSlashOptions } from "./flow/slash.ts";
import type {
	ClientMessage,
	DemoState,
	FlowInfo,
	LogEntry,
	ServerMessage,
	SideState,
	StepOutcome,
} from "./protocol.ts";

const DEMO = path.dirname(fileURLToPath(import.meta.url));
const FLOWS_DIR = path.join(DEMO, "flows");
const LOG_MAX = 300;

export type SideOptions = {
	label: string;
	ref: string;
	/** the checkout to run (built) */
	root: string;
	/** extra environment for this side's bot */
	env?: Record<string, string>;
};

export type DemoOptions = {
	sides: SideOptions[];
	restMs: number;
	gatewayMs: number;
	timerScale?: number;
	/** INTERPUNCT_TEST_FEATURE=1: the test-only commands (fwtest, fwnew) */
	testFeatures?: boolean;
};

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
			...(this.session?.current.as
				? { current: { ...this.session.current } }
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
				const parent = (c as { parent_id?: string }).parent_id;
				return {
					id: c.id,
					name: c.name,
					type: c.type,
					...(parent ? { parentId: parent } : {}),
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
				roles: (g.members.get(u.id)?.roles ?? []).map(
					(r) => g.roles.find((x) => x.id === r)?.name ?? r,
				),
			})),
			roles: g.roles.map((r) => ({ id: r.id, name: r.name })),
			emojis: (
				(g as { emojis?: { id: string; name: string }[] }).emojis ?? []
			).map((e) => ({ id: e.id, name: e.name })),
			messages: [...d.messages.values()]
				.filter((m) => ids.has(m.channel_id) && !m.deleted)
				.sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1))
				.map((m) => s.view(m)),
			names: s.names(),
			modals: Object.fromEntries(
				[...s.modals.entries()].map(([u, m]) => [u, m.data]),
			),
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

/** The flows in demo/flows/. */
export function listFlows(): (FlowInfo & { flow: Flow })[] {
	return fs
		.readdirSync(FLOWS_DIR)
		.filter((f) => f.endsWith(".json"))
		.sort()
		.flatMap((file) => {
			let flow: Flow;
			try {
				flow = parseFlow(
					JSON.parse(
						fs.readFileSync(path.join(FLOWS_DIR, file), "utf8"),
					),
					file,
				);
			} catch (e) {
				// a file saved half-edited while the demo runs: leave it out of the list
				console.error(
					`demo: skipping ${file}: ${(e as Error).message}`,
				);
				return [];
			}
			return [
				{
					file,
					name: flow.name,
					...(flow.description
						? { description: flow.description }
						: {}),
					flow,
				},
			];
		});
}

/** No steps: the default world, to use the server as any of its users. */
export const PLAYGROUND: Flow = { name: "Playground (no steps)", steps: [] };

export class Demo {
	readonly sides: Side[] = [];
	private flow: Flow = PLAYGROUND;
	/** the flow's moves (flow.ts beats): a story's split is played path by path */
	private beats: Beat[] = [];
	private flowFile?: string;
	/** one side's step each: a step's before (left side) first, then after */
	private moves: { beat: number; side: number }[] = [];
	private position = 0;
	private running = false;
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
					side.bot = await startBot(discord, {
						root: o.root,
						...(this.opts.timerScale
							? { timerScale: this.opts.timerScale }
							: {}),
						env: {
							...(this.opts.testFeatures
								? { INTERPUNCT_TEST_FEATURE: "1" }
								: {}),
							...o.env,
						},
					});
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
		this.timer = setInterval(() => this.push(), 200);
	}

	async stop(): Promise<void> {
		clearInterval(this.timer);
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
			this.beats = beats(flow);
			this.flowFile = file;
			this.moves = this.beats.flatMap((b, beat) =>
				this.sides.flatMap((_, side) =>
					b[this.role(side)] ? [{ beat, side }] : [],
				),
			);
			this.position = 0;
			this.running = false;
			this.recorded = [];
			await Promise.all(
				this.sides.map(async (side) => {
					side.results = this.beats.map(() => null);
					side.session = new FlowSession(
						side.discord,
						flow.world ?? DEFAULT_WORLD,
					);
					side.add("step", `new world for "${flow.name}"`);
					const setup = await side.session.start();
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
		return this.sides.length === 2 && i === 0 ? "before" : "after";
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
						`${r.text}: the bot was still busy after 15 s`,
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
				const step = this.beats[move.beat]![this.role(move.side)]!;
				const [o] = (await this.runEverywhere(step, move.side)).filter(
					(x) => x,
				);
				if (o) this.sides[move.side]!.results[move.beat] = o;
				return !o || o.ok;
			} finally {
				this.running = false;
				this.dirty = true;
			}
		});
	}

	/** A user's action from the UI: a step on every side (or one). */
	act(step: Step, side?: number): Promise<void> {
		stepKind(step);
		return this.enqueue(async () => {
			this.recorded.push(step);
			await this.runEverywhere(step, side);
		});
	}

	private async autocomplete(
		m: Extract<ClientMessage, { type: "autocomplete" }>,
	): Promise<ServerMessage> {
		const side = this.sides.find((s) => s.session);
		const s = side?.session;
		if (!side || !s) return { type: "autocomplete", id: m.id, choices: [] };
		try {
			const cmd = s.command(m.command, 1);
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
			const r = await side.discord.waitForInteractionResponse(ix, {
				timeout: 3000,
			});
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
		const first = this.sides.find((s) => s.session);
		return {
			sides: this.sides.map((s) => s.state()),
			users:
				(this.flow.world ?? DEFAULT_WORLD).users?.map((u) => u.name) ??
				DEFAULT_WORLD.users!.map((u) => u.name),
			flows: listFlows().map(({ flow: _f, ...info }) => info),
			flow: {
				...(this.flowFile ? { file: this.flowFile } : {}),
				name: this.flow.name,
				...(this.flow.description
					? { description: this.flow.description }
					: {}),
				steps: this.beats.map((b) => {
					const one = (step: Step) => ({
						text: describeStep(step),
						kind: stepKind(step),
						step,
						...(step.note ? { note: step.note } : {}),
					});
					if (b.shared) return one(b.after!);
					return {
						text: "",
						kind: "split",
						...(b.note ? { note: b.note } : {}),
						split: {
							...(b.before ? { before: one(b.before) } : {}),
							...(b.after ? { after: one(b.after) } : {}),
						},
					};
				}),
				moves: this.moves.length,
				ran: this.position,
				...(this.moves[this.position]
					? { next: this.moves[this.position] }
					: {}),
				running: this.running,
			},
			commands: first
				? [...first.discord.registeredCommands.values()]
				: [],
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
				if (m.file === "") await this.load(PLAYGROUND);
				const found = listFlows().find((f) => f.file === m.file);
				if (found) await this.load(found.flow, found.file);
				break;
			}
			case "reset":
				await this.load(this.flow, this.flowFile);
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
				for (const s of this.sides) s.session?.modals.delete(m.as);
				break;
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
		});
		this.server = server;
		return new Promise((resolve, reject) => {
			// the WebSocketServer re-emits the HTTP server's errors (EADDRINUSE)
			wss.once("error", reject);
			server.listen(port, host, () => resolve(`http://${host}:${port}/`));
		});
	}
}

/** Files the browser may load: the UI, and the flow modules it shares with the server. */
const STATIC = new Map([
	["/", "ui/index.html"],
	["/ui/style.css", "ui/style.css"],
	["/ui/app.ts", "ui/app.ts"],
	["/ui/render.ts", "ui/render.ts"],
	["/ui/markdown.ts", "ui/markdown.ts"],
	["/ui/playback.ts", "ui/playback.ts"],
	["/flow/view.ts", "flow/view.ts"],
	["/flow/flow.ts", "flow/flow.ts"],
	["/flow/slash.ts", "flow/slash.ts"],
]);
const TYPES = new Map([
	[".html", "text/html; charset=utf-8"],
	[".css", "text/css; charset=utf-8"],
	[".ts", "text/javascript; charset=utf-8"],
]);

/** Discord's fonts, if `npm run demo:fonts` put them in demo/fonts/ (git-ignored). */
function serveFont(url: string, res: http.ServerResponse): boolean {
	const name = /^\/fonts\/([a-z0-9-]+\.(?:woff2|css))$/.exec(url)?.[1];
	if (!name) return false;
	const file = path.join(DEMO, "fonts", name);
	if (!fs.existsSync(file)) {
		// no fonts: an empty stylesheet, and the page falls back to Noto Sans
		res.writeHead(name.endsWith(".css") ? 200 : 404, {
			"content-type": "text/css; charset=utf-8",
		}).end("");
		return true;
	}
	res.writeHead(200, {
		"content-type": name.endsWith(".css")
			? "text/css; charset=utf-8"
			: "font/woff2",
		"cache-control": "no-store",
	});
	res.end(fs.readFileSync(file));
	return true;
}

function serveStatic(req: http.IncomingMessage, res: http.ServerResponse) {
	const url = new URL(req.url ?? "/", "http://localhost").pathname;
	if (serveFont(url, res)) return;
	const file = STATIC.get(url);
	if (!file) {
		res.writeHead(404).end("not found");
		return;
	}
	let body = fs.readFileSync(path.join(DEMO, file), "utf8");
	const ext = path.extname(file);
	// the UI is TypeScript: the browser gets it with the types stripped
	if (ext === ".ts") body = stripTypeScriptTypes(body);
	res.writeHead(200, {
		"content-type": TYPES.get(ext),
		"cache-control": "no-store",
	});
	res.end(body);
}
