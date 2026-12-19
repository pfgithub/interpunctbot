// Context menu commands (menu.ts): each message or user command is registered on its own,
// for the members its requirements allow, and runs on the message or member right-clicked;
// the old menu's MSGACT buttons run the command they stand for on the message fetched again.

import { describe, expect, it } from "vitest";
import type { FetchedMessage } from "../../../../src/bot/framework/context";
import type { Feature } from "../../../../src/bot/framework/feature";
import { FeatureRegistry } from "../../../../src/bot/framework/feature";
import {
	messageCommand,
	userCommand,
} from "../../../../src/bot/framework/menu";
import { fail, reply } from "../../../../src/bot/framework/response";
import { route } from "../../../../src/bot/framework/routes";
import { fwHarness } from "../../helpers/framework-harness";
import { base, press } from "../../helpers/interactions";
import { asChannelId, asMessageId, asUserId } from "../../helpers/ids";

const mine: FetchedMessage = {
	id: asMessageId("41"),
	channelId: asChannelId("20"),
	authorId: asUserId("100"),
	content: "from the bot",
};
const theirs: FetchedMessage = {
	...mine,
	id: asMessageId("42"),
	authorId: asUserId("30"),
};

const feature: Feature = {
	name: "menu",
	messageCommands: [
		messageCommand({
			name: "Edit message",
			oldId: "edit",
			requires: { guild: true, runner: ["manage_messages_here"] },
			run: (_ctx, m) =>
				m.authorId === "100"
					? reply("editing " + m.content, { visibility: "private" })
					: fail("not mine"),
		}),
		messageCommand({
			name: "View source",
			oldId: "source",
			run: (_ctx, m) => reply(m.content, { visibility: "private" }),
			runChoice: (_ctx, m, choice) =>
				reply(choice + ": " + m.content, { visibility: "private" }),
		}),
	],
	userCommands: [
		userCommand({
			name: "Wave at",
			requires: { guild: true },
			run: (_ctx, u) =>
				reply(`waving at ${u.id}${u.bot ? " (a bot)" : ""}`, {
					visibility: "private",
				}),
		}),
	],
};

const onMessage = (name: string, target: string) => ({
	...base,
	type: 2,
	data: { type: 3, name, target_id: target, resolved: {} },
});
const onUser = (name: string, target: string, bot = false) => ({
	...base,
	type: 2,
	data: {
		type: 2,
		name,
		target_id: target,
		resolved: { users: { [target]: { id: target, bot } } },
	},
});
type Data = { content: string; flags?: number };
const data = (s: unknown) => (s as { respond: { data: Data } }).respond.data;

describe("context menu commands", () => {
	it("registers each, with who sees it and where", async () => {
		const { fw } = await fwHarness([feature]);
		expect(fw.contextMenuCommands()).toEqual([
			{
				type: 3,
				name: "Edit message",
				description: "",
				default_member_permissions: "8192",
				contexts: [0],
			},
			{
				type: 3,
				name: "View source",
				description: "",
				default_member_permissions: null,
			},
			{
				type: 2,
				name: "Wave at",
				description: "",
				default_member_permissions: null,
				contexts: [0],
			},
		]);
		expect((await fwHarness([])).fw.contextMenuCommands()).toEqual([]);
	});

	it("a message command runs on the message right-clicked; a user command on the member", async () => {
		const { sent, handle, usage } = await fwHarness(
			[feature],
			[mine, theirs],
		);
		await handle(onMessage("View source", "42"));
		await handle(onMessage("View source", "43"));
		await handle(onUser("Wave at", "77"));
		await handle(onUser("Wave at", "78", true));
		await handle(onMessage("interpunct", "42"));
		expect(sent.map(data).map((d) => [d.content, d.flags])).toEqual([
			["from the bot", 64],
			["<:error:0> Couldn't find that message.", 64],
			["waving at 77", 64],
			["waving at 78 (a bot)", 64],
			[expect.stringContaining("no longer exists"), 64],
		]);
		expect(usage).toEqual([
			"context_menu|message View source|ok",
			"context_menu|message View source|ok",
			"context_menu|user Wave at|ok",
			"context_menu|user Wave at|ok",
			"context_menu|unknown|ok",
		]);
	});

	it("checks the command's requirements first", async () => {
		const { sent, handle, usage } = await fwHarness([feature], [mine]);
		await handle(onMessage("Edit message", "41"));
		expect(data(sent[0]).content).toContain("Manage Messages");
		expect(usage).toEqual(["context_menu|message Edit message|denied"]);
	});

	it("an old menu's button runs its command on the message, fetched again", async () => {
		const { sent, handle } = await fwHarness([feature], [mine, theirs]);
		await handle(press("#1#MSGACT|source|20|42"));
		await handle(press("MSGACT|source|20|42|choice"));
		await handle(press("MSGACT|gone|20|42"));
		await handle(press("MSGACT|source|20|43"));
		await handle(press("MSGACT|source"));
		await handle(press("MSGACT|edit|20|41"));
		expect(sent.map(data).map((d) => d.content)).toEqual([
			"from the bot",
			"choice: from the bot",
			"<:error:0> That action is no longer available.",
			"<:error:0> That message isn't there any more.",
			"<:error:0> That message isn't there any more.",
			expect.stringContaining("Manage Messages"),
		]);
	});

	it("refuses duplicate names, bad names and ids, and a route named MSGACT", () => {
		expect(() => new FeatureRegistry([feature, feature])).toThrow(
			'two message commands named "Edit message"',
		);
		// a message command and a user command may share a name
		expect(
			() =>
				new FeatureRegistry([
					feature,
					{
						name: "same",
						messageCommands: [
							messageCommand({
								name: "Wave at",
								run: () => fail(""),
							}),
						],
					},
				]),
		).not.toThrow();
		expect(() =>
			messageCommand({ name: "x".repeat(33), run: () => fail("") }),
		).toThrow("1 to 32 characters");
		expect(() =>
			messageCommand({
				name: "Edit",
				oldId: "Edit",
				run: () => fail(""),
			}),
		).toThrow("lowercase letters");
		expect(
			() =>
				new FeatureRegistry([
					{
						name: "r",
						routes: [
							route({
								prefix: "MSGACT",
								parse: () => ({}),
								handle: () => fail(""),
							}),
						],
					},
				]),
		).toThrow("the route prefix MSGACT is taken");
	});
});
