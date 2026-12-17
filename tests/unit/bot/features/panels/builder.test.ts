// src/bot/features/panels/builder.ts: what each change to the picked button does to the
// builder's state (label, link, emoji, color, role, its place, removing it).

import { ComponentType, PermissionFlagsBits as P } from "discord-api-types/v10";
import { describe, expect, it } from "vitest";
import { panelBuilder } from "../../../../../src/bot/features/panels/builder";
import type {
	BuilderMsg,
	State,
} from "../../../../../src/bot/features/panels/builder-state";
import {
	designCode,
	markdownOf,
	type GuildCtx,
} from "../../../../../src/bot/framework";
import { noteText } from "../../../../../src/bot/features/panels/builder-state";
import { Input } from "../../../../../src/bot/framework/input";
import { fakeGuildState, testCtx } from "../../../helpers/test-ctx";
import { guildPayload, role } from "../../../helpers/guild-payload";
import { asChannelId, asRoleId } from "../../../helpers/ids";

const guilds = () =>
	fakeGuildState("100", [
		guildPayload({
			id: "1",
			ownerId: "9",
			botRoles: ["15"],
			roles: [
				role("1", "@everyone", 0, 0n),
				role("10", "cool", 1, 0n),
				role("15", "inter·punct", 5, P.ManageRoles),
				role("16", "high", 8, 0n),
			],
		}),
	]);

const state = (pick?: number): State => ({
	text: "Pick a role",
	buttons: [
		{
			color: "accept",
			label: "Cool",
			emoji: "🙂",
			action: {
				kind: "role",
				role_id: asRoleId("10"),
				role_name: "cool",
			},
		},
		{
			color: "secondary",
			label: "Site",
			action: { kind: "link", url: "https://interpunct.info" },
		},
		{
			color: "primary",
			label: "",
			emoji: "🎲",
			action: {
				kind: "role",
				role_id: asRoleId("10"),
				role_name: "cool",
			},
		},
	],
	channel: asChannelId("2"),
	emojis: [],
	saved: [],
	note: "Saved.",
	...(pick !== undefined && { pick }),
});

/** The update with its note as the markdown it shows (the state keeps the note's tree). */
const shown = (update: Awaited<ReturnType<typeof panelBuilder.update>>) => {
	const s = update && "state" in update ? update.state : undefined;
	if (!s?.note) return update;
	return { ...update, state: { ...s, note: markdownOf(noteText(s.note)) } };
};

/** A modal submit's text fields. */
const modal = (fields: Record<string, string>) =>
	new Input({
		fields: new Map(
			Object.entries(fields).map(([k, value]) => [
				k,
				{ kind: "text" as const, value },
			]),
		),
	});

/** A role select's press: what Discord sends with the message's values. */
const roleSelect = (values: string[]) =>
	new Input({ select: { values, type: ComponentType.RoleSelect } });

describe("panel builder: changing the picked button", () => {
	const cases: [string, number | undefined, BuilderMsg, Input?][] = [
		["label, nothing picked", undefined, { t: "label" }],
		["label: the form", 0, { t: "label" }],
		["label: set", 0, { t: "label" }, modal({ label: " New " })],
		[
			"label: empty, with an emoji",
			0,
			{ t: "label" },
			modal({ label: "" }),
		],
		["label: empty, no emoji", 1, { t: "label" }, modal({ label: " " })],
		["url, a role button", 0, { t: "url" }],
		["url: the form", 1, { t: "url" }],
		["url: bad", 1, { t: "url" }, modal({ url: "nope" })],
		["url: set", 1, { t: "url" }, modal({ url: " https://a.example " })],
		["emoji, nothing picked", undefined, { t: "emoji", values: ["x"] }],
		["emoji: set", 1, { t: "emoji", values: ["123"] }],
		["emoji: none, with a label", 0, { t: "emoji", values: ["none"] }],
		["emoji: empty, with a label", 0, { t: "emoji", values: [] }],
		["emoji: none, no label", 2, { t: "emoji", values: ["none"] }],
		["color: set", 1, { t: "color", values: ["deny"] }],
		["color: unknown", 1, { t: "color", values: ["pink"] }],
		["color, nothing picked", undefined, { t: "color", values: ["deny"] }],
		["role: set", 2, { t: "role", values: ["10"] }, roleSelect(["10"])],
		[
			"role: a link button",
			1,
			{ t: "role", values: ["10"] },
			roleSelect(["10"]),
		],
		["role: none chosen", 0, { t: "role", values: [] }, roleSelect([])],
		[
			"role: can't be given",
			0,
			{ t: "role", values: ["16"] },
			roleSelect(["16"]),
		],
		["role: @everyone", 0, { t: "role", values: ["1"] }, roleSelect(["1"])],
		["move, nothing picked", undefined, { t: "move", by: 1 }],
		["move: right", 0, { t: "move", by: 1 }],
		["move: left", 2, { t: "move", by: -1 }],
		["move: past the start", 0, { t: "move", by: -1 }],
		["move: past the end", 2, { t: "move", by: 1 }],
		["remove", 1, { t: "remove" }],
		["remove, nothing picked", undefined, { t: "remove" }],
	];
	it.each(cases)("%s", async (_name, pick, msg, input) => {
		const ctx = Object.assign(
			testCtx({ guilds: guilds(), userId: "9" }),
			input && { input },
		) as GuildCtx;
		const update = await panelBuilder.update(state(pick), msg, ctx);
		expect(shown(update)).toMatchSnapshot();
	});
});

/** A design: a line of text and `rows` rows of five link buttons. */
const linkDesign = (rows: number) =>
	designCode([
		{ type: 10, content: "Pick a role" },
		...Array.from({ length: rows }, (_, r) => ({
			type: 1 as const,
			components: Array.from({ length: 5 }, (_, b) => ({
				type: 2 as const,
				style: 5 as const,
				label: `Link ${r * 5 + b + 1}`,
				url: `https://${r * 5 + b + 1}.example`,
			})),
		})),
	]);

describe("panel builder: a design as the text", () => {
	it.each([
		["no links", 0],
		["its links join the buttons", 1],
		["more links than fit", 4],
	])("%s", async (_name, rows) => {
		const ctx = Object.assign(testCtx({ guilds: guilds(), userId: "9" }), {
			input: modal({ text: linkDesign(rows) }),
		}) as GuildCtx;
		const update = await panelBuilder.update(state(), { t: "text" }, ctx);
		expect(shown(update)).toMatchSnapshot();
	});
});
