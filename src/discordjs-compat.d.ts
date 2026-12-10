// discord.js 14.16 dropped send()/sendTyping() from PartialGroupDMChannel, so
// they're no longer on the TextBasedChannel union the old code sends to.
// Bots never receive messages from group DMs, so restore the old typing
// instead of narrowing every `msg.channel.send(...)` call site.
// TODO: switch call sites to `channel.isSendable()` / SendableChannels.
import "discord.js";

declare module "discord.js" {
	interface PartialGroupDMChannel {
		send(options: string | MessagePayload | MessageCreateOptions): Promise<Message>;
		sendTyping(): Promise<void>;
	}
}
