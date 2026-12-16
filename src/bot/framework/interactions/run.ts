// Running an interaction's handler: an element press, a route, the message menu and its
// buttons, or a slash command with its options read as arguments.

import * as d from "discord-api-types/v10";
import { ArgError } from "../args/core";
import { runCommand } from "../command";
import type { Ctx, Runtime } from "../context";
import { usageErrorText } from "../docs/command-docs";
import { inactive, pressElement } from "../elements/press";
import { runMessageAction, showMessageMenu } from "../menu";
import { markup, raw, slashMention } from "../markup";
import { message } from "../message";
import { loadCommandPrefix } from "../naming";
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
		await send(inactive());
		return "ok";
	}
	if (target.kind === "retired") {
		runtime.usage.event("element_stale", "retired", i.guild_id);
		await send(
			reply(
				markup`These buttons have a new home. ${await target.now(ctx)}`,
				{
					visibility: "private",
				},
			),
		);
		return "ok";
	}
	if (target.kind === "unknown") {
		if (i.type === d.InteractionType.ModalSubmit) {
			await send(fail(EXPIRED_FORM));
			return "ok";
		}
		if (i.type !== d.InteractionType.ApplicationCommand) {
			if (i.type === d.InteractionType.MessageComponent)
				log.info("unknown button", {
					kind: target.prefix,
				});
			await send(fail(GONE_BUTTON));
			return "ok";
		}
		// a command: answered after the visibility check below
	}
	if (target.kind === "element") return await runElement(r, target);
	if (target.kind === "route") return await runRoute(r, target);
	if (target.kind === "action") {
		await send(
			await handlerResponse(() =>
				runMessageAction(target.actions, ctx, target.parts),
			),
		);
		return "ok";
	}
	if (i.type !== d.InteractionType.ApplicationCommand) return "ok";
	if (await cantSeeChannel(r)) return "ok"; // answered: not a failure of the command
	if (target.kind === "unknown") {
		// a command that was removed: Discord can show it for a while after
		await send(
			fail(
				markup`This command no longer exists. To see the commands, use ${slashMention("help")}.`,
			),
		);
		return "ok";
	}
	if (target.kind === "menu") {
		await send(
			await handlerResponse(() =>
				showMessageMenu(
					target.actions.values(),
					ctx,
					ctx.channelId,
					target.messageId,
				),
			),
		);
		return "ok";
	}
	return await runSlashCommand(r, target);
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
		await send(inactive());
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

/** Whether the bot can't see the channel, so a command can't answer there: then says so. */
async function cantSeeChannel({ runtime, ctx, send }: Run): Promise<boolean> {
	const botPerms = runtime.guilds.botPermissionsFor(ctx.channelId);
	if (
		botPerms === undefined ||
		(botPerms & d.PermissionFlagsBits.ViewChannel) !== 0n
	)
		return false;
	await send({
		kind: "reply",
		message: message(
			raw(
				"I can't see this channel, so I can't answer here. Give my role the **View Channel** permission in this channel's permissions, then try again.",
			),
		),
		visibility: "private",
	});
	return true;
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
			const text = usageErrorText(
				cmd,
				outcome.error,
				runtime.docs,
				ctx.t,
				{
					slash: true,
					prefix: await loadCommandPrefix(ctx),
				},
			);
			await send(fail(raw(text)));
			return "usage";
		}
		case "response":
			await send(outcome.response);
			return "ok";
	}
}

/** A press of a button the bot no longer has. */
const GONE_BUTTON =
	"I don't have this button anymore, so it does nothing. Use the command again to get new buttons.";
/** A form no handler takes. */
const EXPIRED_FORM =
	"This form is out of date. Open it again from its button or command.";
