// When the bot became ready, for the uptime in `ip!stats`: the bot (src/bot/app.ts) marks it
// on its gateway's READY and gives it to the features that show it.

export class ReadyTime {
	private at = 0;

	/** Records that the bot is ready now. */
	mark(now = Date.now()): void {
		this.at = now;
	}

	/** When the bot was last ready (0 before it was). */
	since(): number {
		return this.at;
	}
}
