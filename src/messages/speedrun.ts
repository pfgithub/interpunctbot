import Info from "../Info";
import { messages, safe } from "../../messages";

export const speedrunMessages = {
	requires_setup: (info: Info): string =>
		`Speedrun commands have not been set up on this server. Set them up with \`${info.prefix}speedrun set https://speedrun.com/game Category Name\`.
> More Info: <https://interpunct.info/speedrun>`,
	invalid_category_name: (
		info: Info,
		categoryName: string,
		categoryNames: string[],
	): string =>
		safe`The category ${categoryName} is not on the selected game. Valid categories are: ${categoryNames.join(
			", ",
		)}.
> More Info: <https://interpunct.info/speedrun>`,
	no_wr_found: (info: Info): string => `No world record found.
> More Info: <https://interpunct.info/speedrun>`,
	no_run_for_position: (
		info: Info,
		position: number,
	): string => `No run found in ${messages.nd(position)} place.
> More Info: <https://interpunct.info/speedrun>`,
	position_required: (info: Info): string =>
		`A position is required, such as \`${info.prefix}speedrun leaderboard 26\`
> More Info: <https://interpunct.info/speedrun>`,
};
