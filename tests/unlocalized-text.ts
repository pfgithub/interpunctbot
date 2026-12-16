// The tests pass literal strings where user-visible text goes (src/bot/framework/i18n.ts's
// Unlocalized): they check the framework's handling of text, not the bot's words.

declare module "../src/bot/framework/i18n" {
	interface TextOptions {
		unlocalizedText: true;
	}
}

export {};
