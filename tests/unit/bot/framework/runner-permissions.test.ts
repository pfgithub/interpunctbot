// requires.ts runnerPermissionsIn / runnerHasIn: the runner's permissions in a channel a
// command was given.

import { PermissionFlagsBits as P } from "discord-api-types/v10";
import { expect, test } from "vitest";
import type { Ctx } from "../../../../src/bot/framework/context";
import {
	runnerHasIn,
	runnerPermissionsIn,
} from "../../../../src/bot/framework/requires";
import { asChannelId } from "../../helpers/ids";

/** A ctx in server 10 (or a DM) whose runner has `perms` in channel 20, and nothing known elsewhere. */
const ctx = (perms: bigint | undefined, inServer = true): Ctx =>
	({
		guild: inServer ? { id: "10" } : undefined,
		user: { id: "30", roles: ["40"] },
		guilds: {
			permissionsFor: (
				guildId: string,
				channelId: string,
				userId: string,
				roles: readonly string[],
			) =>
				guildId === "10" &&
				channelId === "20" &&
				userId === "30" &&
				roles[0] === "40"
					? perms
					: undefined,
		},
	}) as unknown as Ctx;
const here = asChannelId("20");
const elsewhere = asChannelId("21");

test("the runner's permissions in the channel, with its overwrites", () => {
	expect(runnerPermissionsIn(ctx(P.SendMessages), here)).toBe(P.SendMessages);
	expect(runnerPermissionsIn(ctx(P.SendMessages), elsewhere)).toBeUndefined();
	expect(
		runnerPermissionsIn(ctx(P.SendMessages, false), here),
	).toBeUndefined();
});

test("has every one of them; unknown is no", () => {
	const send = P.ViewChannel | P.SendMessages;
	expect(runnerHasIn(ctx(send), here, send)).toBe(true);
	expect(runnerHasIn(ctx(P.ViewChannel), here, send)).toBe(false);
	expect(runnerHasIn(ctx(undefined), here, send)).toBe(false);
	expect(runnerHasIn(ctx(send, false), here, send)).toBe(false);
});
