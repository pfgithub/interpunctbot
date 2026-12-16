// A message as the demo page and the flow runner see it: the bot's, empty, with `over`.

import type { ViewMessage } from "../../../sim/flow/view";

export function viewMessage(over: Partial<ViewMessage> = {}): ViewMessage {
	return {
		id: "1",
		channelId: "2",
		author: { id: "9", name: "inter·punct", bot: true },
		content: "",
		embeds: [],
		components: [],
		attachments: [],
		flags: 0,
		reactions: [],
		edited: false,
		timestamp: "2026-01-01T00:00:00.000Z",
		type: 0,
		pings: { users: [], everyone: false },
		...over,
	};
}
