// The top.gg description (generated from the bot's /help page by src/bot/site/sitegen.ts).
import topgg from "../generated/topgg.md?raw";

export function GET(): Response {
	return new Response(topgg, {
		headers: { "content-type": "text/markdown; charset=utf-8" },
	});
}
