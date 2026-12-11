// src/bot/framework/roles.ts: who may give a role, from our guild state.

import { PermissionFlagsBits as P } from "discord-api-types/v10";
import { describe, expect, it } from "vitest";
import { canManageRole } from "../../../src/bot/framework/roles";
import { fakeGuildState, testCtx } from "../../../src/bot/framework/testing";
import { guildPayload, role } from "./helpers";

function guilds(botRoles = ["15"]) {
	return fakeGuildState("100", [
		guildPayload({
			id: "1",
			ownerId: "9",
			botRoles,
			roles: [
				role("1", "@everyone", 0, 0n),
				role("10", "low", 1, 0n),
				role("11", "mods", 3, P.ManageRoles),
				role("12", "same position, higher id", 3, 0n),
				role("13", "admins", 2, P.Administrator),
				role("14", "top", 9, 0n),
				role("16", "managers without the permission", 8, 0n),
				role("15", "inter·punct", 5, P.ManageRoles),
				role("17", "low twin, lower id", 1, 0n),
			],
		}),
	]);
}

const check = (
	roleId: string,
	who: "runner" | "bot",
	user: { userId?: string; roles?: string[] } = {},
	g = guilds(),
) =>
	canManageRole(
		testCtx({ guilds: g, guildId: "1", userId: "5", ...user }),
		roleId,
		who,
	);

describe("canManageRole", () => {
	it("the runner needs Manage Roles in the server", () => {
		expect(check("10", "runner", { roles: ["16"] })).toBe("manage_roles");
		expect(check("10", "runner", { roles: [] })).toBe("manage_roles");
		expect(check("10", "runner", { roles: ["11"] })).toBeUndefined();
	});

	it("and a highest role at or above the role (ties: the lower id is higher)", () => {
		expect(check("14", "runner", { roles: ["11"] })).toBe("too_low");
		// mods (3, id 11) sort above "same position, higher id" (3, id 12)
		expect(check("12", "runner", { roles: ["11"] })).toBeUndefined();
		// holding the role itself is enough
		expect(check("11", "runner", { roles: ["11"] })).toBeUndefined();
		// the highest of several roles counts
		expect(check("16", "runner", { roles: ["11", "14"] })).toBeUndefined();
	});

	it("Administrator and the owner skip the position check", () => {
		expect(check("14", "runner", { roles: ["13"] })).toBeUndefined();
		expect(check("14", "runner", { userId: "9", roles: [] })).toBe(
			undefined,
		);
	});

	it("the bot's own roles", () => {
		expect(check("10", "bot")).toBeUndefined();
		expect(check("14", "bot")).toBe("too_low");
		expect(check("10", "bot", {}, guilds(["10"]))).toBe("manage_roles");
	});

	it("unknown guilds, roles and users are refused", () => {
		expect(check("404", "runner", { roles: ["11"] })).toBe("unknown");
		expect(
			canManageRole(
				testCtx({
					guilds: guilds(),
					guildId: null,
					userId: "5",
					roles: ["11"],
				}),
				"10",
				"runner",
			),
		).toBe("unknown");
		expect(
			canManageRole(
				testCtx({
					guilds: guilds(),
					guildId: "2",
					userId: "5",
					roles: ["11"],
				}),
				"10",
				"runner",
			),
		).toBe("unknown");
	});

	it("a role of another guild is unknown, whatever the roles say", () => {
		const g = fakeGuildState("100", [
			...[
				guildPayload({
					id: "1",
					ownerId: "9",
					botRoles: ["15"],
					roles: [
						role("1", "@everyone", 0, 0n),
						role("15", "bot", 5, P.ManageRoles),
					],
				}),
			],
			guildPayload({
				id: "2",
				ownerId: "9",
				botRoles: ["25"],
				roles: [
					role("2", "@everyone", 0, 0n),
					role("26", "other", 1, 0n),
				],
			}),
		]);
		expect(
			canManageRole(testCtx({ guilds: g, guildId: "1" }), "26", "bot"),
		).toBe("unknown");
	});

	it("checks a stored user by a ctx with their id and roles", () => {
		const ctx = testCtx({
			guilds: guilds(),
			guildId: "1",
			userId: "5",
			roles: [],
		});
		expect(canManageRole(ctx, "10", "runner")).toBe("manage_roles");
		expect(
			canManageRole(
				{ ...ctx, user: { id: "6", roles: ["11"] } },
				"10",
				"runner",
			),
		).toBeUndefined();
	});
});
