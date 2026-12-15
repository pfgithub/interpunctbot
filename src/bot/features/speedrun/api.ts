// speedrun.com's API (https://github.com/speedruncomorg/api): only the fields used here.

import { fetchJson } from "../../../lib/fetch-json";
import { logger } from "../../../observability/log";

const log = logger("speedrun");

export type Category = {
	id: string;
	name: string;
	weblink: string;
	type: "per-game" | "per-level";
	rules: string;
};

type Game = {
	id: string;
	assets: { [key: string]: { uri: string } | undefined };
};

type Run = {
	place: number;
	run: {
		weblink: string;
		comment: string | null;
		players: { id: string }[];
		times: { primary_t: number };
	};
};

type Player = {
	id: string;
	names: { international: string };
	weblink: string;
	location?: { country: { code: string } };
};

export type Leaderboard = {
	runs: Run[];
	category: { data: Category };
	game: { data: Game };
	players: { data: Player[] };
};

/** The games with this abbreviation, with their categories. */
export async function gamesByAbbreviation(
	abbreviation: string,
): Promise<(Game & { categories: { data: Category[] } })[]> {
	const start = Date.now();
	const res = await fetchJson<{
		data: (Game & { categories: { data: Category[] } })[];
	}>`https://www.speedrun.com/api/v1/games?abbreviation=${abbreviation}&embed=categories`;
	log.debug("games loaded", { took_ms: Date.now() - start });
	return res.data;
}

/** The game's full-game categories. */
export async function gameCategories(gameId: string): Promise<Category[]> {
	const start = Date.now();
	const res = await fetchJson<{
		data: Category[];
	}>`https://www.speedrun.com/api/v1/games/${gameId}/categories`;
	log.debug("categories loaded", { took_ms: Date.now() - start });
	return res.data.filter((cat) => cat.type === "per-game");
}

export async function category(id: string): Promise<Category> {
	return (
		await fetchJson<{
			data: Category;
		}>`https://www.speedrun.com/api/v1/categories/${id}`
	).data;
}

export async function leaderboard(
	gameId: string,
	categoryId: string,
): Promise<Leaderboard> {
	return (
		await fetchJson<{
			data: Leaderboard;
		}>`https://www.speedrun.com/api/v1/leaderboards/${gameId}/category/${categoryId}?embed=category,players,game`
	).data;
}
