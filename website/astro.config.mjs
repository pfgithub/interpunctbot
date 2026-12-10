// The interpunct.info website. Pages in src/content/docs are generated from the bot's code
// (npm run docs:gen in the repository root); see plans/modernization.md, Phase 5.
import { readFileSync } from "node:fs";
import { defineConfig } from "astro/config";
import starlight from "@astrojs/starlight";

const sidebar = JSON.parse(readFileSync(new URL("./src/generated/sidebar.json", import.meta.url), "utf-8"));
const redirectTable = JSON.parse(readFileSync(new URL("./redirects.json", import.meta.url), "utf-8"));
const redirects = Object.fromEntries(Object.entries(redirectTable).filter(([k]) => k.startsWith("/") && !k.startsWith("//")));

export default defineConfig({
	site: "https://interpunct.info",
	trailingSlash: "ignore",
	redirects,
	integrations: [
		starlight({
			title: "inter·punct",
			description: "inter·punct, a Discord bot: games, tickets, autodelete, quick ranks and more.",
			logo: { src: "./src/assets/logo.svg" },
			favicon: "/favicon.ico",
			social: [{ icon: "discord", label: "Support server", href: "https://discord.gg/e7BmyqD" }],
			sidebar,
			customCss: ["./src/styles/interpunct.css"],
			head: [
				{ tag: "script", attrs: { src: "/syntax.js", defer: true } },
			],
			pagefind: true,
			lastUpdated: false,
		}),
	],
});
