import { defineCollection, z } from "astro:content";
import { glob } from "astro/loaders";

export const collections = {
	docs: defineCollection({
		loader: glob({ pattern: "**/*.md", base: "./src/content/docs" }),
		schema: z.object({
			title: z.string(),
			description: z.string().optional(),
			/** the page's URL ("/help/fun/eval/"); generated pages always set it */
			path: z.string(),
		}),
	}),
};
