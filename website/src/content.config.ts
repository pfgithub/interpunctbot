import { defineCollection } from "astro:content";
import { z } from "astro/zod";
import { glob } from "astro/loaders";

export const collections = {
	docs: defineCollection({
		// built from the bot's code (npm run docs:gen in the repository root, not committed)
		loader: glob({
			pattern: ["generated/**/*.md"],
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
