// speedrun.com's API (https://github.com/speedruncomorg/api): only the fields used here.

import { fetchJson } from "../../../lib/fetch-json";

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

/** A run's place on the leaderboard, and the run. */
export type Placed = {
	place: number;
	run: {
		weblink: string;
		comment: string | null;
		players: ({ rel: "user"; id: string } | Guest)[];
		times: { primary_t: number };
	};
};

/** A runner without a speedrun.com account: a name, and no id or page. */
type Guest = { rel: "guest"; name: string };

type Player =
	| {
			rel: "user";
			id: string;
			names: { international: string };
			weblink: string;
			location?: { country: { code: string } };
	  }
	| Guest;

export type Leaderboard = {
	runs: Placed[];
	category: { data: Category };
	game: { data: Game };
	players: { data: Player[] };
};

/** The games with this abbreviation, with their categories. */
export async function gamesByAbbreviation(
	abbreviation: string,
): Promise<(Game & { categories: { data: Category[] } })[]> {
	const res = await fetchJson<{
		data: (Game & { categories: { data: Category[] } })[];
	}>`https://www.speedrun.com/api/v1/games?abbreviation=${abbreviation}&embed=categories`;
	return res.data;
}

/** The game's full-game categories. */
export async function gameCategories(gameId: string): Promise<Category[]> {
	const res = await fetchJson<{
		data: Category[];
	}>`https://www.speedrun.com/api/v1/games/${gameId}/categories`;
	return fullGame(res.data);
}

/** The full-game categories of `categories`: the leaderboards the commands read. */
export function fullGame(categories: readonly Category[]): Category[] {
	return categories.filter((cat) => cat.type === "per-game");
}

/** One category, by its id. */
export async function category(id: string): Promise<Category> {
	return (
		await fetchJson<{
			data: Category;
		}>`https://www.speedrun.com/api/v1/categories/${id}`
	).data;
}

/** A full-game category's leaderboard, with its category, game and players. */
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
