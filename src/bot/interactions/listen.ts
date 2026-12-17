// Interactions from the gateway go to the command framework, which answers every one.

import * as d from "discord-api-types/v10";
import type { Bot } from "../app";
import { startedWork } from "../../observability/background";
import { logger } from "../../observability/log";
import { InteractionResponder } from "./responder";

const log = logger("interactions");

type Deps = Pick<Bot, "core" | "rest" | "framework" | "sensitivePictures">;

/** Answer interactions (through the framework). */
export function listenForInteractions(bot: Deps): void {
	bot.core.on(d.GatewayDispatchEvents.InteractionCreate, ({ data }) => {
		// the event is handled once the answer is (the tests' gatewayEventHandled)
		startedWork(
			bot.framework
				.handleInteraction(
					data,
					new InteractionResponder(bot.rest, data, (channelId, m) =>
						bot.sensitivePictures.sent(channelId, m),
					),
				)
				.catch((e: unknown) => log.error("handler failed", { err: e })),
		);
	});
}
