// When the bot became ready, for the uptime in `ip!stats`: the bot (src/bot/app.ts) marks it
// on its gateway's READY and gives it to the features that show it.

export class ReadyTime {
	private readyAt: number | undefined;

	/** Records that the bot is ready now. */
	mark(now = Date.now()): void {
		this.readyAt = now;
	}

	/** When the bot was last ready; undefined before its first READY. */
	at(): number | undefined {
		return this.readyAt;
	}
}
