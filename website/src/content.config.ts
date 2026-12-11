import { defineCollection, z } from "astro:content";
import { glob } from "astro/loaders";

export const collections = {
	docs: defineCollection({
		// generated/: built from the bot's code (npm run docs:gen in the repository root, not
		// committed); pages/: hand-written prose
		loader: glob({
			pattern: ["generated/**/*.md", "pages/**/*.md", "!**/README.md"],
			base: "./src/content",
		}),
		schema: z.object({
			title: z.string(),
			description: z.string().optional(),
			/** the page's URL ("/help/fun/eval/") */
			path: z.string(),
		}),
	}),
};
