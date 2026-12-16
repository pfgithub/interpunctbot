// src/bot/framework/roles.ts: who may give a role.

import { PermissionFlagsBits as P } from "discord-api-types/v10";
import { describe, expect, it } from "vitest";
import { canManageRole } from "../../../../src/bot/framework/roles";
import { fakeGuildState, testCtx } from "../../helpers/test-ctx";
import { guildPayload, role } from "../../helpers/guild-payload";
import { asRoleId } from "../../helpers/ids";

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
				role("12", "same position, newer", 3, 0n),
				role("13", "admins", 2, P.Administrator),
				role("14", "high", 5, 0n),
				role("15", "inter·punct", 4, P.ManageRoles),
				role("16", "bot without manage roles", 6, 0n),
			],
		}),
	]);
}

const can = (
	roleText: string,
	who: "runner" | "bot",
	opts: Parameters<typeof testCtx>[0] = {},
) =>
	canManageRole(
		testCtx({ guilds: guilds(), ...opts }),
		asRoleId(roleText),
		who,
	);

describe("canManageRole", () => {
	it("the runner needs Manage Roles in the server", () => {
		expect(can("10", "runner")).toBe("permission");
		expect(can("10", "runner", { roles: ["11"] })).toBe(true);
	});

	it("the role must be below the runner's highest role", () => {
		// same position: the older role (lower id) is higher
		expect(can("12", "runner", { roles: ["11"] })).toBe(true);
		expect(can("14", "runner", { roles: ["11"] })).toBe("position");
	});

	it("the runner's own highest role isn't below it", () => {
		// Discord only lets a member give roles strictly below their highest role
		expect(can("11", "runner", { roles: ["11"] })).toBe("position");
	});

	it("the owner may give any role", () => {
		expect(can("16", "runner", { userId: "9" })).toBe(true);
	});

	it("Administrator may give only roles below their highest role", () => {
		// Discord keeps the role order for Administrator too (only the owner is exempt)
		expect(can("14", "runner", { roles: ["13"] })).toBe("position");
		expect(can("10", "runner", { roles: ["13"] })).toBe(true);
	});

	it("a role the guild doesn't have can't be given", () => {
		expect(can("999", "runner", { roles: ["11"] })).toBe("position");
	});

	it("the bot: its own roles", () => {
		expect(can("11", "bot")).toBe(true);
		expect(can("14", "bot")).toBe("position");
		expect(
			canManageRole(
				testCtx({ guilds: guilds(["16"]) }),
				asRoleId("10"),
				"bot",
			),
		).toBe("permission");
	});

	it("unknown guild state: the bot may (Discord decides), the runner may not", () => {
		const unknown = fakeGuildState("100", []);
		expect(
			canManageRole(testCtx({ guilds: unknown }), asRoleId("10"), "bot"),
		).toBe(true);
		expect(
			canManageRole(
				testCtx({ guilds: unknown }),
				asRoleId("10"),
				"runner",
			),
		).toBe("permission");
	});

	it("outside a guild nobody may", () => {
		expect(can("10", "bot", { guildId: null })).toBe("permission");
	});
});
