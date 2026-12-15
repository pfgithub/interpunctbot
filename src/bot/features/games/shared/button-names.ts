// The games' button names with values in them: a tag, then the values, joined by commas
// ("T,1,2" is tic tac toe's tile 1, 2). The name is part of the custom_id of buttons
// already posted (shared/game.ts buttonNameCodec), so the format stays as it is.

/** A button name: `tag` and then `values`, comma separated. */
export function buttonName(
	tag: string,
	...values: readonly (string | number)[]
): string {
	return [tag, ...values].join(",");
}

/** Everything after `tag,` in `name`, or undefined for another tag. */
export function valueOf(name: string, tag: string): string | undefined {
	return name.startsWith(tag + ",") ? name.slice(tag.length + 1) : undefined;
}

const number = (text: string | undefined): number | undefined => {
	const n = text === undefined || text === "" ? NaN : Number(text);
	return Number.isFinite(n) ? n : undefined;
};

/** The one number after `tag`, or undefined for another tag or no number. */
export function numberOf(name: string, tag: string): number | undefined {
	const value = valueOf(name, tag);
	return value === undefined ? undefined : number(value);
}

/** The two numbers after `tag`, or undefined for another tag or anything else. */
export function pairOf(
	name: string,
	tag: string,
): [number, number] | undefined {
	const parts = valueOf(name, tag)?.split(",");
	if (parts?.length !== 2) return undefined;
	const [a, b] = parts.map(number);
	return a === undefined || b === undefined ? undefined : [a, b];
}
