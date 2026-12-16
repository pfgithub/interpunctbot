// What a stored text may ping, decided from its setter (framework/mentions.ts).

import { PermissionFlagsBits as P } from "discord-api-types/v10";
import { describe, expect, it } from "vitest";
import {
	hasMentionEveryone,
	setterMentions,
	textWithMentions,
} from "../../../../src/bot/framework/mentions";
import { fakeGuildState, testCtx } from "../../helpers/test-ctx";
import { guildPayload, role } from "../../helpers/guild-payload";

const guilds = fakeGuildState("100", [
	guildPayload({
		id: "1",
		ownerId: "9",
		roles: [
			role("1", "@everyone", 0, 0n),
			role("11", "pingers", 1, P.MentionEveryone),
			role("12", "open", 2, 0n, true),
			role("13", "closed", 3, 0n),
		],
	}),
]);
const text = "@here <@5> <@&12> <@&13>";

describe("stored texts' mentions", () => {
	it("with Mention Everyone (a role, or the owner): everything the text mentions", () => {
		for (const ctx of [
			testCtx({ guilds, roles: ["11"] }),
			testCtx({ guilds, userId: "9" }),
		]) {
			expect(hasMentionEveryone(ctx)).toBe(true);
			expect(setterMentions(ctx, text)).toEqual({
				parse: ["everyone"],
				users: ["5"],
				roles: ["12", "13"],
			});
		}
	});

	it("without: the users and the mentionable roles; outside servers nothing special", () => {
		const ctx = testCtx({ guilds });
		expect(hasMentionEveryone(ctx)).toBe(false);
		expect(setterMentions(ctx, text)).toEqual({
			parse: [],
			users: ["5"],
			roles: ["12"],
		});
		expect(hasMentionEveryone(testCtx({ guilds, guildId: null }))).toBe(
			false,
		);
	});

	it("a text sent with stored mentions", () => {
		expect(
			textWithMentions("hi", {
				parse: ["everyone"],
				users: ["5"],
				roles: [],
			}).pings,
		).toEqual({ users: ["5"], roles: [], everyone: true });
	});
});
