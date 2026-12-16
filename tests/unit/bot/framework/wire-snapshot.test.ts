// Everything the framework sends for the features on it (autodelete and the test feature),
// as Discord's JSON: slash registrations, interaction responses, text command replies and
// the messages handlers send. The file snapshot pins it byte for byte, so a change to the
// message model can't change what existing commands, routes and elements send.

import { compactJson } from "../../../harness/wire";
import { allComponents, type Component } from "../../../../sim/flow/view";
import * as d from "discord-api-types/v10";
import { describe, expect, it, vi } from "vitest";
import type { AutodeleteRule } from "../../../../src/bot/features/autodelete/storage";
import {
	button,
	message,
	modal,
	wireMessage,
} from "../../../../src/bot/framework/message";
import {
	markup,
	mention,
	raw,
	Text,
} from "../../../../src/bot/framework/markup";
import {
	labelled,
	textInput,
	wireModal,
} from "../../../../src/bot/framework/modal";
import { wireView } from "../../../../src/bot/framework/view";
import { frameworkTest } from "../../../fixtures/features/fwtest";
import { autodeleteCommands } from "../../../../src/bot/features/autodelete";
import { asMessageId } from "../../helpers/ids";
import {
	press,
	slashCommand as slashCommandFrom,
	submit,
} from "../../helpers/interactions";
import {
	MEMBER,
	OTHER,
	OWNER,
	slashValue,
	textValue,
	wireHarness,
} from "../../helpers/wire-harness";

const rules: AutodeleteRule[] = [];
vi.mock(
	"../../../../src/bot/features/autodelete/storage",
	async (original) => ({
		...(await original<object>()),
		loadRules: async () => rules,
		addRule: async (_guild: string, rule: Omit<AutodeleteRule, "id">) => {
			if (rules.length >= 2) return { limit: 2 };
			const id = rules.length + 1;
			rules.push({ ...rule, id } as AutodeleteRule);
			return { id };
		},
		removeRule: async (_guild: string, id: number) => {
			const i = rules.findIndex((r) => r.id === id);
			if (i < 0) return false;
			rules.splice(i, 1);
			return true;
		},
	}),
);

async function setup() {
	return wireHarness([autodeleteCommands, frameworkTest], {
		runtime: (log) => ({
			discord: {
				async send(channelId, msg) {
					log.push({ send: channelId, body: wireView(msg) });
					return { id: asMessageId("999") };
				},
				async edit(channelId, messageId, msg) {
					log.push({
						edit: [channelId, messageId],
						body: wireView(msg, { edit: true }),
					});
				},
				async react(channelId, messageId, emoji) {
					log.push({ react: [channelId, messageId, emoji] });
				},
			},
		}),
	});
}

const slashCommand = (
	path: string[],
	options: object[],
	resolved: object,
	user = OWNER,
) => slashCommandFrom(path, options, resolved, { user });

const click = (customId: string, user = OWNER) =>
	press(customId, { messageId: "60", from: { user } });

const submitOn = (customId: string, values: string[], onMessage: boolean) =>
	submit(customId, values, onMessage ? { messageId: "60" } : {});

type Resp = { respond?: { type: number; data?: Record<string, unknown> } };
function customIds(entry: unknown): string[] {
	const respond = (entry as Resp).respond;
	// messages only (4: reply, 7: update), not a modal's text inputs
	if (respond?.type !== 4 && respond?.type !== 7) return [];
	// every custom_id in the message: legacy rows, or a layout's nested components
	return allComponents(
		(respond.data?.components ?? []) as Component[],
	).flatMap((c) => (typeof c.custom_id === "string" ? [c.custom_id] : []));
}

describe("what the framework sends", () => {
	it("is byte-identical to the snapshot", async () => {
		const { fw, log, interact, text } = await setup();

		log.push({ slash: Object.fromEntries(fw.slashCommands((s) => s)) });

		// every slash command, with an option for each argument, and with none
		for (const [path, cmd] of fw.registry.slash) {
			const options: object[] = [];
			let resolved = {};
			for (const [name, a] of Object.entries(cmd.args)) {
				const v = slashValue(a.kind);
				options.push({ name, ...v.option });
				resolved = { ...resolved, ...v.resolved };
			}
			const words = path.split(" ");
			await interact("/" + path, slashCommand(words, options, resolved));
			if (options.length)
				await interact(
					"/" + path + " (no options)",
					slashCommand(words, [], {}),
				);
			await interact(
				"/" + path + " (as a member)",
				slashCommand(words, options, resolved, MEMBER),
			);
		}

		// every text command (aliases too), with an argument for each, with none, as a
		// member, and with a reply that alerts
		for (const [name, cmd] of fw.registry.text) {
			const args = Object.values(cmd.args)
				.map((a) => textValue(a.kind))
				.join(" ");
			await text("ip!" + name + " " + args, name, args);
			await text("ip!" + name + " (alerting)", name, args, {
				alert: true,
			});
			if (args) await text("ip!" + name + " (no args)", name, "");
			await text("ip!" + name + " (as a member)", name, args, {
				user: MEMBER,
			});
		}

		// the counter element: each of its buttons, the modal and its submit
		await interact("counter", slashCommand(["fwtest", "counter"], [], {}));
		const created = log.at(-1);
		// each button of the latest render (a press that changes the state renders again)
		const latest = () =>
			customIds(log.filter((e) => customIds(e).length).at(-1));
		for (let n = 0; n < customIds(created).length; n++) {
			const id = latest()[n]!;
			await interact("press " + id, click(id));
		}
		const rename = latest().find((id) => id.endsWith("|r"))!;
		await interact("rename", click(rename));
		const modalId = (log.at(-1) as Resp).respond!.data!.custom_id as string;
		await interact("submit rename", submitOn(modalId, ["Renamed"], true));
		await interact("stale press", click(customIds(created)[0]!));
		await interact("gone", click("E|FWCOUNT|zzz|0|a"));
		await interact("old kind", click("E|NOPE|1|0|a"));
		await interact("bad message", click("E|FWCOUNT|1|0|q"));

		// the route
		await interact("post", click(`#0#FWPOST|${OTHER}`));
		await interact("post as a member", click(`#0#FWPOST|${OTHER}`, MEMBER));
		await interact("post bad", click("FWPOST|x"));

		// autocomplete
		for (const [path, cmd] of fw.registry.slash)
			for (const [name, a] of Object.entries(cmd.args))
				if (a.autocomplete)
					await interact("autocomplete /" + path + " " + name, {
						...slashCommand(
							path.split(" "),
							[{ name, type: 3, value: "1", focused: true }],
							{},
						),
						type: d.InteractionType.ApplicationCommandAutocomplete,
					});

		// a DM
		const {
			guild_id: _g,
			member: _m,
			...dm
		} = slashCommand(
			["fwtest", "echo"],
			[{ name: "word", type: 3, value: "hi" }],
			{},
		);
		await interact("DM", { ...dm, user: { id: OWNER } });

		// what the features above don't use
		log.push({
			messages: [
				message(undefined),
				message(markup`*${"<@1> @everyone"}*`),
				message(
					markup`${mention({ user: "1", ping: true })} ${mention({ role: "2", ping: true })} ${mention({ user: "3", ping: false })}`,
				),
				message(
					new Text("@everyone", {
						users: [],
						roles: [],
						everyone: true,
					}),
				),
				message(raw("**raw**")),
				message("buttons", [
					[
						button({ label: "a", customId: "A" }),
						button({ label: "b", style: "primary", customId: "B" }),
						button({
							style: "success",
							emoji: "🎉",
							customId: "C",
						}),
						button({
							label: "d",
							style: "danger",
							disabled: true,
							customId: "D",
						}),
						button({ emoji: "<:name:123>", customId: "E" }),
					],
					[
						button({ label: "link", url: "https://example.com" }),
						button({
							emoji: "<a:anim:456>",
							url: "https://example.com/2",
						}),
					],
				]),
			].map(wireMessage),
			modals: [
				modal({
					title: "T",
					customId: "M",
					items: [
						labelled({
							label: "L",
							key: "l",
							input: textInput({}),
						}),
					],
				}),
				modal({
					title: "Every option",
					customId: "M|1",
					items: [
						labelled({
							label: "Short",
							key: "short",
							input: textInput({
								style: "short",
								value: "v",
								placeholder: "p",
								required: true,
								minLength: 1,
								maxLength: 10,
							}),
						}),
						labelled({
							label: "Long",
							key: "long",
							input: textInput({
								style: "paragraph",
								required: false,
							}),
						}),
					],
				}),
			].map(wireModal),
		});

		await expect(
			// error codes are random
			compactJson(log).replace(
				/this code: `[0-9a-z]+`/g,
				"this code: `CODE`",
			),
		).toMatchFileSnapshot("__snapshots__/wire.txt");
	});
});
