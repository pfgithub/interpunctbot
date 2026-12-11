import { ownGet } from "../../../safekeys";
import * as nr from "../../../NewRouter";
import { globalKnex } from "../../../db";
import client from "../../../../bot";
import Info from "../../../Info";
import {
	InteractionHandled,
	InteractionHelper,
} from "../../../SlashCommandManager";
import { assertNever, perr } from "../../../lib/errors";
import { requestInput2, ResponseType } from "../../../RequestManager";
import * as discord from "discord.js";
import * as d from "discord-api-types/v10";
import { Routes } from "discord-api-types/v10";
import {
	BasicKeys,
	ButtonStyle,
	RenderActionButton,
	RenderActionButtonAction,
	RenderActionButtonActionCallback,
	RenderActionButtonActionCallbackOpt,
	SampleMessage,
	button,
	componentRow,
} from "../../../lib/buttons";
import {
	Game,
	GameID,
	GameKind,
	HandleInteractionResponse,
	IKey,
} from "../../../lib/gameTypes";
import { games } from "./registry";

// FILE TODO:
// the id arg for making a button should accept a distinct "button key" type
// everything should be migrated to the new system
// maybe: the new system could be changed to allow "overlays"? like
//   basically react hooks. those are scary though, it's easy to
//   break states across updates.
// test. these uis are possible to test because they have identifiers
//   for every button. just have to move stuff away from using info
//   directly and towards using proper non-hacky abstractions.

type GameData = {
	kind: GameKind;
	state: unknown;
	stage: number;
};

function numToGameID(num: number): GameID {
	return (num.toString(36) as GameID).padStart(7, "0");
}
function gameIDToNum(game_id: GameID): number {
	return parseInt(game_id, 36);
}

// type InteractionKey = `GAME|${GameID}|${GameKind}|${number}|${string}`; // ID|KIND|STAGE|NAME
type InteractionKey = string; // some things don't like the above type
function getInteractionKey(
	id: GameID,
	kind: GameKind,
	stage: number,
	name: string,
): InteractionKey {
	//eslint-disable-next-line @typescript-eslint/restrict-template-expressions
	const res: InteractionKey = `GAME|${id}|${kind}|${stage}|${name}`;
	if (res.length > 100) throw new Error("interaction key too long");
	return res;
}
function parseInteractionKey(key: InteractionKey): {
	game_id: GameID;
	kind: GameKind;
	stage: number;
	name: string;
} {
	const [, a, b, c, d_d] = key.split("|") as [
		string,
		string,
		string,
		string,
		string,
	];
	return {
		game_id: a,
		kind: b as GameKind,
		stage: +c,
		name: d_d,
	};
}

// Games are rows of the command framework's `elements` table (kind, stage, state as JSON
// text, last_used), where the `games` rows were copied with their ids
// (migrations/20261211150000_games_to_elements.js).
async function insertGame(kind: GameKind, state: unknown): Promise<GameID> {
	const [{ id }] = (await globalKnex!("elements")
		.insert({
			kind,
			stage: 0,
			state: JSON.stringify(state),
			last_used: Date.now(),
		})
		.returning("id")) as [{ id: number | string }];
	// Postgres returns a bigint as a string
	return numToGameID(Number(id));
}
async function createGame<T>(game: Game<T>, state: T) {
	return await insertGame(game.kind, state);
}
async function readGame(id: number): Promise<GameData | undefined> {
	const [row]: {
		kind: GameKind;
		stage: number | string;
		state: string;
	}[] = await globalKnex!("elements")
		.where({ id })
		.select("kind", "stage", "state");
	if (!row) return undefined;
	return {
		kind: row.kind,
		stage: Number(row.stage),
		state: JSON.parse(row.state) as unknown,
	};
}
async function findGameData(game_id: GameID): Promise<GameData | undefined> {
	const id = gameIDToNum(game_id);
	if (!Number.isSafeInteger(id) || id < 1) return undefined;
	// every interaction keeps the game alive for another 90 days (src/retention.ts)
	const touched = await globalKnex!("elements")
		.where({ id })
		.update({ last_used: Date.now() });
	if (touched === 0) return undefined;
	return await readGame(id);
}
async function getGameData(game_id: GameID): Promise<GameData> {
	const game = await readGame(gameIDToNum(game_id));
	if (!game) throw new Error("no game " + game_id);
	return game;
}

async function renderGame(info: Info, game_id: GameID) {
	const game_data = await getGameData(game_id);

	const key = (name: string) =>
		getInteractionKey(game_id, game_data.kind, game_data.stage, name);
	await client.rest.post(Routes.channelMessages(info.message.channel.id), {
		body: games[game_data.kind].render(game_data.state, key, info),
	});
}

// TODO rather than incrementing stage, generate a random id
// this will prevent a race condition when two buttons are clicked
// at the same time and both fetch from the db before the db is updated by either.
// actually it shouldn't matter too much, the only invalid state will be in what buttons are
// visible and that's fine

async function updateGameState<T>(
	info: Info,
	ikey: IKey,
	state: T,
	opts: { edit_original?: InteractionHelper } = {},
): Promise<InteractionHandled<T>> {
	// get new game data
	const upd_game_data: GameData = {
		kind: ikey.kind,
		stage: ikey.stage + 1,
		state: state,
	};
	// 1: send updated message

	const key = (name: string) =>
		getInteractionKey(
			ikey.game_id,
			upd_game_data.kind,
			upd_game_data.stage,
			name,
		);
	const msgv = games[upd_game_data.kind].render(
		upd_game_data.state,
		key,
		info,
	);
	if (opts.edit_original) {
		await opts.edit_original.editOriginal({
			...msgv,
			allowed_mentions: { parse: [] },
		});
	} else if (info.raw_interaction) {
		await info.raw_interaction.sendRaw({
			type: 7,
			data: { ...msgv, allowed_mentions: { parse: [] } },
		});
	} else {
		await info.accept();
		await client.rest.post(
			Routes.channelMessages(info.message.channel.id),
			{
				body: msgv,
			},
		);
	}

	// 2: accept interaction
	// await info.accept();
	// TODO use interactions rather than info.accept()
	// 3: update in db
	await globalKnex!("elements")
		.where({ id: gameIDToNum(ikey.game_id) })
		.update({
			stage: upd_game_data.stage,
			state: JSON.stringify(upd_game_data.state),
			last_used: Date.now(),
		});
	// return handle token
	return { __interaction_handled: true as unknown as T };
}
async function errorGame(
	info: Info,
	message: string,
): Promise<InteractionHandled<any>> {
	await info.error(message);
	return { __interaction_handled: true };
}

/**
 * One game's clicks one at a time. A click reads the game, handles it, answers Discord and
 * saves the new state; without this, a click that arrived before the previous one was saved
 * read the old state: a click on the new buttons was "no longer active", and a double click
 * applied two moves over each other. A game's interactions all come to the process with its
 * guild's shard (or shard 0 for DMs), so an in-process lock is enough.
 */
const gameLocks = new Map<string, Promise<void>>();
async function withGameLock<T>(
	game_id: GameID,
	fn: () => Promise<T>,
): Promise<T> {
	const key = String(game_id);
	const previous = gameLocks.get(key) ?? Promise.resolve();
	let release!: () => void;
	const mine = new Promise<void>((r) => (release = r));
	const tail = previous.then(() => mine);
	gameLocks.set(key, tail);
	await previous;
	try {
		return await fn();
	} finally {
		release();
		if (gameLocks.get(key) === tail) gameLocks.delete(key);
	}
}

nr.ginteractionhandler["GAME"] = {
	async handle(info, custom_id) {
		const ikey = parseInteractionKey(custom_id);
		await withGameLock(ikey.game_id, () => handleGameClick(info, ikey));
	},
};

async function handleGameClick(
	info: Info,
	ikey: IKey & { name: string },
): Promise<void> {
	{
		const game_state = await findGameData(ikey.game_id);
		if (!game_state) {
			await errorGame(info, "This game no longer exists.");
			return;
		}
		// the kind comes from the button; it must match the stored game
		const game =
			ikey.kind === game_state.kind
				? ownGet<Game<any>>(games, game_state.kind)
				: undefined;

		if (!game || game_state.stage !== ikey.stage) {
			await errorGame(info, "This button is no longer active.");
			return;
		}

		let res = game.handleInteraction({
			state: game_state.state,
			key_name: ikey.name,
			author_id: info.message.author.id,
			info,
			ikey,
		});
		while (res.kind === "async") {
			res = await res.handler(info);
		}
		if (res.kind === "update_state") {
			await updateGameState(info, ikey, res.state);
		} else if (res.kind === "error") {
			await errorGame(info, res.msg);
		} else if (res.kind === "other") {
			await res.handler(info);
		} else if (res.kind === "replace_content") {
			await info.raw_interaction!.sendRaw({
				type: 7,
				data: { ...res.content, allowed_mentions: { parse: [] } },
			});
		} else if (res.kind === "reply_hidden") {
			return await info.raw_interaction!.sendRaw({
				type: 4,
				data: { ...res.response, flags: 1 << 6 },
			});
		} else if (res.kind === "modal") {
			await info.raw_interaction!.replyModal(res.modal);
		} else assertNever(res);
	}
}

async function duplicateGame<T>(game: Game<T>, game_state: T) {
	return await insertGame(game.kind, game_state);
}

export function showPlayAgainstYourselfMenu<T>(
	res: Game<T>,
	state: T,
): HandleInteractionResponse<T> {
	return {
		kind: "async",
		handler: async (info) => {
			const dupe_key = await duplicateGame(res, state);
			return {
				kind: "reply_hidden",
				response: {
					content: "You are already in the game.",
					embeds: [],
					components: [
						componentRow([
							button(
								getInteractionKey(
									dupe_key,
									res.kind,
									0,
									BasicKeys.joining.join_anyway,
								),
								"Play against yourself",
								"secondary",
								{},
							),
						]),
					],
					allowed_mentions: { parse: [] },
				},
			};
		},
	};
}

export function mkbtn<T>(
	label: string,
	color: ButtonStyle,
	opts: { disabled?: boolean; emoji?: string },
	action: RenderActionButtonAction<T>,
): RenderActionButton<T> {
	return {
		kind: "button",

		label,
		color,
		action,
		disabled: opts.disabled,
		emoji: opts.emoji ? { id: opts.emoji } : undefined,
	};
}
export function callback<T>(
	id: string,
	...cb: [
		...RenderActionButtonActionCallbackOpt<T>[],
		RenderActionButtonActionCallback<T>,
	]
): RenderActionButtonAction<T> {
	return {
		kind: "callback",
		id,
		cb: (author_id, info, ikey) => {
			for (const a of cb) {
				const res = a(author_id, info, ikey);
				if (res) return res;
			}
			throw new Error("unreachable");
		},
	};
}

export const textinput_handlers = new Map<
	string,
	(value: string, input_info: Info) => void
>();

let global_id = 0;

function getModal<T>(
	current_value: string,
	style: d.TextInputStyle,
	cb: (a: string) => HandleInteractionResponse<T>,
	info: Info,
	ikey: IKey,
	opts: RequestInputOpts,
): HandleInteractionResponse<T> {
	const custom_id = (
		"#" +
		global_id++ +
		"#" +
		Date.now() +
		"#" +
		Math.random()
	).substr(0, 100);

	textinput_handlers.set(custom_id, (value, input_info) => {
		handleResponseV(cb(value), input_info, input_info, ikey, opts);
	});

	return {
		kind: "modal",
		modal: {
			custom_id,
			title: "Text Input",
			components: [
				{
					type: d.ComponentType.ActionRow,
					components: [
						{
							type: d.ComponentType.TextInput,
							custom_id: "value",
							style: style, // paragraph
							label: "Text",
							min_length: 0,
							max_length: 2000,
							required: true,
							value: current_value,
							placeholder: "",
						},
					],
				},
			],
		},
	};
}

export function requestTextInput<T>(
	info: Info,
	ikey: IKey,
	current_value: string,
	cb: (a: string) => HandleInteractionResponse<T>,
): HandleInteractionResponse<T> {
	return getModal(current_value, d.TextInputStyle.Short, cb, info, ikey, {});
}
export function requestLongTextInput<T>(
	info: Info,
	ikey: IKey,
	current_value: string,
	cb: (a: string) => HandleInteractionResponse<T>,
): HandleInteractionResponse<T> {
	return getModal(
		current_value,
		d.TextInputStyle.Paragraph,
		cb,
		info,
		ikey,
		{},
	);
}
export function requestRoleInput<T>(
	info: Info,
	ikey: IKey,
	cb: (a: discord.Role) => HandleInteractionResponse<T>,
): HandleInteractionResponse<T> {
	return requestInput(
		info,
		ikey,
		(res): HandleInteractionResponse<T> => {
			if (res.kind !== "role")
				return { kind: "error", msg: "Expected role." };
			return cb(res.value);
		},
		{ slash: "give role", base: "giverole {Role name or id}" },
	);
}

type RequestInputOpts = { note?: undefined | string } | undefined;

export function requestEmojiInput<T>(
	info: Info,
	ikey: IKey,
	cb: (a: { id: string }) => HandleInteractionResponse<T>,
	opts?: RequestInputOpts,
): HandleInteractionResponse<T> {
	return requestInput(
		info,
		ikey,
		(res): HandleInteractionResponse<T> => {
			if (res.kind !== "emoji")
				return { kind: "error", msg: "Expected emoji." };
			return cb(res.value);
		},
		{ slash: "give emoji", base: "giveemoji {Emoji or emoji id}" },
		opts,
	);
}
function handleResponseV<T>(
	hir: HandleInteractionResponse<T>,
	input_info: Info,
	info: Info,
	ikey: IKey,
	opts: RequestInputOpts,
): void {
	perr(
		(async () => {
			let resp = hir;
			while (resp.kind === "async") {
				resp = await resp.handler(input_info);
			}
			if (resp.kind === "error") {
				return await input_info.error(resp.msg);
			} else if (resp.kind === "update_state") {
				// the same game's clicks wait for this update (see withGameLock)
				await withGameLock(ikey.game_id, () =>
					updateGameState<T>(
						info,
						ikey,
						resp.state,
						info === input_info
							? {}
							: { edit_original: info.raw_interaction! },
					),
				);
				const setmsg =
					"✓ Set." + (opts?.note != null ? "\n" + opts.note : "");
				if (input_info !== info) {
					if (input_info.raw_interaction) {
						await input_info.raw_interaction.replyHiddenHideCommand(
							setmsg,
						);
					} else {
						await input_info.success(setmsg);
					}
				}
			} else if (resp.kind === "other") {
				return await resp.handler(input_info);
			} else if (resp.kind === "reply_hidden") {
				if (info.raw_interaction) {
					return await input_info.raw_interaction!.sendRaw({
						type: 4,
						data: { ...resp.response, flags: 1 << 6 },
					});
				} else {
					return await info.accept();
				}
			} else if (resp.kind === "replace_content") {
				await info.raw_interaction!.editOriginal({
					...resp.content,
					allowed_mentions: { parse: [] },
				});
			} else if (resp.kind === "modal") {
				await info.raw_interaction!.replyModal(resp.modal);
			} else assertNever(resp);
		})().catch(async (e) => {
			console.log(e);
			return await input_info.error("Internal error.");
		}),
		"responding to input",
	);
}
function requestInput<T>(
	info: Info,
	ikey: IKey,
	cb: (a: ResponseType) => HandleInteractionResponse<T>,
	messages: { slash: string; base: string; entire?: string },
	opts?: RequestInputOpts,
): HandleInteractionResponse<T> {
	requestInput2(info.message.author.id, (response, input_info) => {
		handleResponseV(cb(response), input_info, info, ikey, opts);
	});
	const key = (name: string) =>
		getInteractionKey(ikey.game_id, ikey.kind, ikey.stage, name);
	const msgv: SampleMessage = {
		content:
			messages.entire ??
			"Please type <:slash:848339665093656607>`/" +
				messages.slash +
				"` or `" +
				info.prefix +
				messages.base +
				"`",
		components: [
			componentRow([button(key("*RELOAD*"), "Cancel", "primary", {})]),
		],
		allowed_mentions: { parse: [] },
		embeds: [],
	};
	return {
		kind: "replace_content",
		content: {
			...msgv,
			allowed_mentions: { parse: [] },
		},
	};
}

export { createGame, renderGame };
