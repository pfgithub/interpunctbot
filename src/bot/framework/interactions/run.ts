// Running an interaction's handler: an element press, a route, a context menu command, an
// old menu's button, or a slash command with its options read as arguments.

import * as d from "discord-api-types/v10";
import { ArgError } from "../args/core";
import { runCommand } from "../command";
import type { Ctx, Runtime } from "../context";
import { usageErrorText } from "../docs/command-docs";
import { inactive, pressElement } from "../elements/press";
import type { AnyElement } from "../elements";
import { runOldMenuButton } from "../menu";
import { slashMention } from "../markup";
import { loadCommandPrefix } from "../naming";
import { movedNotice } from "../notices";
import { checkRequires } from "../requires";
import { fail, handlerResponse, reply, type Response } from "../response";
import type { UsageResult } from "../../../observability/command-usage";
import { logger } from "../../../observability/log";
import { namesOf } from "./names";
import type { Target } from "./target";

const log = logger("interactions");

export async function run(
	runtime: Runtime,
	i: d.APIInteraction,
	target: Target,
	ctx: Ctx,
	send: (r: Response) => Promise<void>,
	/** a select's values or a modal's text inputs, appended to the custom_id's parts */
	inputs: string[],
): Promise<UsageResult> {
	const r: Run = { runtime, i, ctx, send, inputs };
	if (target.kind === "stale") {
		runtime.usage.event("element_stale", "refused", i.guild_id);
		await send(inactive(ctx.t));
		return "ok";
	}
	if (target.kind === "retired") {
		runtime.usage.event("element_stale", "retired", i.guild_id);
		await send(
			reply(ctx.t.framework.stale.newHome(await target.now(ctx)), {
				visibility: "private",
			}),
		);
		return "ok";
	}
	if (target.kind === "fresh") return await openFresh(r, target.element);
	if (target.kind === "unknown") {
		if (i.type === d.InteractionType.ModalSubmit) {
			await send(fail(ctx.t.framework.stale.oldForm));
			return "ok";
		}
		if (i.type !== d.InteractionType.ApplicationCommand) {
			if (i.type === d.InteractionType.MessageComponent)
				log.info("unknown button", {
					kind: target.prefix,
				});
			await send(
				fail(ctx.t.framework.stale.goneButton(slashMention("help"))),
			);
			return "ok";
		}
		// a command: answered below
	}
	if (target.kind === "element") return await runElement(r, target);
	if (target.kind === "route") return await runRoute(r, target);
	if (target.kind === "action") {
		let denied = false;
		await send(
			await handlerResponse(() =>
				runOldMenuButton(
					target.commands,
					ctx,
					target.parts,
					async (cmd) => {
						const no = await checkRequires(cmd.requires, ctx, {
							ownerIds: runtime.ownerIds,
							action: usingCommand(ctx, cmd.name),
						});
						denied = !!no;
						return no ? fail(no) : undefined;
					},
				),
			),
		);
		return denied ? "denied" : "ok";
	}
	// "Keep editing" is answered before a handler runs (interactions.ts)
	if (
		target.kind === "form" ||
		i.type !== d.InteractionType.ApplicationCommand
	)
		return "ok";
	if (target.kind === "unknown" && target.moved) {
		// a command a rename replaced: Discord can show it for a while after
		await send(
			reply(
				await movedNotice(
					ctx,
					"/" + target.moved.path,
					target.moved.now,
					target.moved.area,
				),
				{ visibility: "private" },
			),
		);
		return "ok";
	}
	if (target.kind === "unknown") {
		// a command that was removed: Discord can show it for a while after
		await send(
			fail(ctx.t.framework.stale.goneCommand(slashMention("help"))),
		);
		return "ok";
	}
	if (target.kind === "message" || target.kind === "user")
		return await runContextCommand(r, target);
	return await runSlashCommand(r, target);
}

/**
 * "Open a new one" under a stale press's answer: the element's first page as a new private
 * message, if the presser may use the element.
 */
async function openFresh(
	{ runtime, ctx, send }: Run,
	el: AnyElement,
): Promise<UsageResult> {
	const denied = await checkRequires(el.requires ?? {}, ctx, {
		ownerIds: runtime.ownerIds,
	});
	if (denied) {
		await send(fail(denied));
		return "denied";
	}
	// the element's requires are met: its home gets the ctx it declares
	const state: unknown = await el.home!(ctx);
	await send(await el.create(ctx, state, { visibility: "private" }));
	return "ok";
}

/** What a denial says the member tried: "use **Save as reply**". */
const usingCommand = (ctx: Ctx, name: string) =>
	ctx.t.framework.requires.use(ctx.t.framework.menu.named(name));

/** A message or user command (menu.ts): its requirements checked, then run on its target. */
async function runContextCommand(
	{ runtime, ctx, send }: Run,
	target: Extract<Target, { kind: "message" | "user" }>,
): Promise<UsageResult> {
	const denied = await checkRequires(target.command.requires, ctx, {
		ownerIds: runtime.ownerIds,
		action: usingCommand(ctx, target.command.name),
	});
	if (denied) {
		await send(fail(denied));
		return "denied";
	}
	await send(
		await handlerResponse(async () => {
			if (target.kind === "user")
				return await target.command.run(ctx, target.user);
			const m = await ctx.discord.fetchMessage(
				ctx.channelId,
				target.messageId,
			);
			return m
				? await target.command.run(ctx, m)
				: fail(ctx.t.framework.menu.messageGone);
		}),
	);
	return "ok";
}

/** An interaction being answered: from where, by whom, and how to answer it. */
type Run = {
	runtime: Runtime;
	i: d.APIInteraction;
	ctx: Ctx;
	send: (r: Response) => Promise<void>;
	/** a select's values or a modal's text inputs */
	inputs: string[];
};

/** A press on a persistent element (elements/press.ts pressElement). */
async function runElement(
	{ runtime, i, ctx, send, inputs }: Run,
	target: Extract<Target, { kind: "element" }>,
): Promise<UsageResult> {
	const pressed = "message" in i ? i.message : undefined;
	const { responses, denied, stale, error } = await pressElement(
		target.element,
		target.press,
		inputs,
		{
			...ctx,
			element: { id: target.press.id, stage: target.press.stage },
		},
		{
			ownerIds: runtime.ownerIds,
			message: pressed && {
				layout:
					((pressed.flags ?? 0) & d.MessageFlags.IsComponentsV2) !==
					0,
			},
		},
	);
	if (stale) runtime.usage.event("element_stale", stale, i.guild_id);
	// a stored state the element can't render: the presser was told it's no longer
	// active, and the error goes to the reports
	if (error !== undefined) {
		const names = namesOf(target, ctx.surface, i);
		runtime.reportError(i.guild_id, names.source, error, {
			channel_id: ctx.channelId,
			user_id: ctx.user.id,
			route: names.usage[1],
		});
	}
	for (const r of responses) await send(r);
	return denied ? "denied" : "ok";
}

/** A press on a route's button, or its modal's submit (routes.ts). */
async function runRoute(
	{ runtime, ctx, send, inputs }: Run,
	target: Extract<Target, { kind: "route" }>,
): Promise<UsageResult> {
	const route = target.route;
	const args: unknown = route.parse([...target.parts, ...inputs]);
	if (args === undefined) {
		await send(inactive(ctx.t));
		return "ok";
	}
	const denied = await checkRequires(route.requires ?? {}, ctx, {
		ownerIds: runtime.ownerIds,
	});
	if (denied) {
		await send(fail(denied));
		return "denied";
	}
	await send(await handlerResponse(() => route.handle(ctx, args)));
	return "ok";
}

/** A slash command: its options read as its arguments, then run (command.ts runCommand). */
async function runSlashCommand(
	{ runtime, i, ctx, send }: Run,
	target: Extract<Target, { kind: "slash" }>,
): Promise<UsageResult> {
	const cmd = target.command;
	const resolved = (i.data as d.APIChatInputApplicationCommandInteractionData)
		.resolved;
	const outcome = await runCommand(cmd, ctx, runtime.ownerIds, () => {
		const scope = { guildId: ctx.guild?.id, guilds: runtime.guilds };
		const args: { [name: string]: unknown } = {};
		for (const [name, a] of Object.entries(cmd.args)) {
			const value = target.options.find((o) => o.name === name);
			const parsed: unknown = a.fromSlash(
				value && "value" in value ? value : undefined,
				resolved,
				scope,
			);
			if (parsed instanceof ArgError) return { error: parsed };
			args[name] = parsed;
		}
		return { args };
	});
	switch (outcome.kind) {
		case "denied":
			await send(fail(outcome.text));
			return "denied";
		case "usage": {
			const usage = usageErrorText(
				cmd,
				outcome.error,
				runtime.docs,
				ctx.t,
				{
					slash: true,
					prefix: await loadCommandPrefix(ctx),
				},
			);
			await send(fail(usage.text, usage.buttons));
			return "usage";
		}
		case "response":
			await send(outcome.response);
			return "ok";
	}
}
