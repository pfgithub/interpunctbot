// src/bot/features/styles: the samples `ip!styles buttons` and `ip!styles layouts` post,
// exactly as they are built.

import { describe, expect, it } from "vitest";
import type { GuildCtx } from "../../../../../src/bot/framework";
import { buttonsTopic } from "../../../../../src/bot/features/styles/components";
import { layoutsTopic } from "../../../../../src/bot/features/styles/layouts";
import { testCtx } from "../../../helpers/test-ctx";
import {
	sampleLabel,
	type Topic,
} from "../../../../../src/bot/features/styles/topic";

/** Posts each of the topic's samples, as `ip!styles <name> <n>` does. */
async function postAll(ctx: GuildCtx, name: string, topic: Topic) {
	let n = 0;
	for (const sample of topic.samples(ctx.guildT))
		await sample.post(ctx, sampleLabel(ctx.guildT, name, ++n, sample.what));
}

describe("styles samples", () => {
	it("buttons: the three samples", async () => {
		const ctx = testCtx({ userId: "7", channelId: "8" });
		await postAll(ctx as GuildCtx, "buttons", buttonsTopic);
		expect(ctx.sent).toMatchSnapshot();
	});

	it("layouts: the five samples", async () => {
		const ctx = testCtx({ userId: "7", channelId: "8" });
		await postAll(ctx as GuildCtx, "layouts", layoutsTopic);
		expect(ctx.sent).toMatchSnapshot();
	});
});
