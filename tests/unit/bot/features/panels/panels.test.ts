// src/bot/features/panels/stored-panel.ts: a saved panel as the message it sends.

import { PermissionFlagsBits as P } from "discord-api-types/v10";
import { describe, expect, it } from "vitest";
import {
	panelMessage,
	urlProblem,
	type SavedPanel,
} from "../../../../../src/bot/features/panels/stored-panel";
import { roleError } from "../../../../../src/bot/features/panels/buttons";
import { en } from "../../../../../src/bot/catalogs";
import { fakeGuildState, testCtx } from "../../../helpers/test-ctx";
import { guildPayload, role } from "../../../helpers/guild-payload";
import { asRoleId } from "../../../helpers/ids";
import { markdownOf } from "../../../../../src/bot/framework";

const guilds = () =>
	fakeGuildState("100", [
		guildPayload({
			id: "1",
			ownerId: "9",
			botRoles: ["15"],
			roles: [
				role("1", "@everyone", 0, 0n),
				role("10", "cool", 1, 0n),
				role("11", "mods", 3, P.ManageRoles),
				role("15", "inter·punct", 5, P.ManageRoles),
				role("16", "high", 8, 0n),
			],
		}),
	]);

const roleButton = (roleText: string) => ({
	color: "accept" as const,
	label: "Get",
	action: {
		kind: "role" as const,
		role_id: asRoleId(roleText),
		role_name: "x",
	},
});

const ids = (m: ReturnType<typeof panelMessage>) =>
	"message" in m
		? m.message
				.rows!.flat()
				// as JSON: a Plain is its text
				.map((b) =>
					"customId" in b
						? b.customId
						: (JSON.parse(JSON.stringify(b)) as unknown),
				)
		: markdownOf(m.error);

describe("panelMessage", () => {
	const ctx = (roles: string[]) =>
		testCtx({ guilds: guilds(), userId: "5", roles });

	it("role buttons carry their sender; other buttons; a link it can't open", () => {
		const panel: SavedPanel = {
			content: "Pick",
			rows: [
				[
					roleButton("10"),
					{
						color: "primary",
						label: "",
						action: { kind: "nothing" },
					},
					{
						color: "deny",
						label: "Site",
						action: { kind: "link", url: "ftp://x" },
					},
					{
						color: "deny",
						label: "?",
						action: { kind: "open_ticket" },
					},
				],
			],
		};
		// a link it can't open isn't sent
		expect(ids(panelMessage(ctx(["11"]), panel, "send"))).toContain(
			"A link must start with `https://` or `http://`.",
		);
		// a preview's opens the website's page that says what's wrong
		expect(ids(panelMessage(ctx(["11"]), panel, "preview"))).toEqual([
			"GRANTROLE|10|5",
			"NONE",
			{
				type: "button",
				label: "Site",
				disabled: false,
				url: "https://interpunct.info/invalid-url.html?reason=A%20link%20must%20start%20with%20%60https%3A%2F%2F%60%20or%20%60http%3A%2F%2F%60.",
			},
			"UNSUPPORTED",
		]);
	});

	it("roles that can't be given: an error to send, a reason in a preview", () => {
		const panel: SavedPanel = {
			rows: [
				[
					roleButton("404"),
					roleButton("1"),
					roleButton("16"),
					roleButton("10"),
				],
			],
		};
		expect(ids(panelMessage(ctx(["11"]), panel, "send"))).toBe(
			"<@&404> (@x) isn't a role on this server anymore.",
		);
		expect(ids(panelMessage(ctx(["11"]), panel, "preview"))).toEqual([
			"ERROR_PERMS|missing|404",
			"ERROR_PERMS|missing|1",
			"ERROR_PERMS|runner|16",
			"GRANTROLE|10|5",
		]);
		expect(ids(panelMessage(ctx([]), panel, "preview"))).toContain(
			"ERROR_PERMS|runner|10",
		);
		// the owner may, the bot (below "high") may not
		const owner = testCtx({ guilds: guilds(), userId: "9" });
		expect(ids(panelMessage(owner, panel, "preview"))).toContain(
			"ERROR_PERMS|bot|16",
		);
	});
});

describe("a preview's role button with no role (a saved panel of the old editor)", () => {
	it("gets the bare ERROR_PERMS id, which says the role can't be given", () => {
		const panel: SavedPanel = {
			rows: [
				[
					{
						color: "accept",
						label: "Get",
						action: { kind: "role" },
					},
				],
			],
		};
		const ctx = testCtx({ guilds: guilds(), userId: "5", roles: ["11"] });
		expect(ids(panelMessage(ctx, panel, "preview"))).toEqual([
			"ERROR_PERMS",
		]);
		// pressing it answers with the reason that names no role
		expect(roleError.parse([])).toEqual({});
	});
});

describe("urlProblem", () => {
	it("an http or https URL of up to 512 characters", () => {
		const url = "https://example.com/";
		expect(
			markdownOf(urlProblem(en, url + "x".repeat(512 - url.length))),
		).toBeUndefined();
		expect(
			markdownOf(urlProblem(en, url + "x".repeat(513 - url.length))),
		).toBe("A link can have at most 512 characters.");
		expect(markdownOf(urlProblem(en, ""))).toBe("The button has no link.");
		expect(markdownOf(urlProblem(en, "ftp://example.com"))).toBe(
			"A link must start with `https://` or `http://`.",
		);
	});
});
