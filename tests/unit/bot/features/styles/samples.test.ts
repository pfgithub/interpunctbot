// src/bot/features/styles: the samples `ip!styles buttons` and `ip!styles layouts` post,
// exactly as they are built.

import { describe, expect, it } from "vitest";
import type { GuildCtx } from "../../../../../src/bot/framework";
import { buttonsTopic } from "../../../../../src/bot/features/styles/components";
import { layoutsTopic } from "../../../../../src/bot/features/styles/layouts";
import { testCtx } from "../../../helpers/test-ctx";

describe("styles samples", () => {
	it("buttons: the three samples", async () => {
		const ctx = testCtx({ userId: "7", channelId: "8" });
		await buttonsTopic.post(ctx as GuildCtx);
		expect(ctx.sent).toMatchSnapshot();
	});

	it("layouts: the five samples", async () => {
		const ctx = testCtx({ userId: "7", channelId: "8" });
		await layoutsTopic.post(ctx as GuildCtx);
		expect(ctx.sent).toMatchSnapshot();
	});
});
