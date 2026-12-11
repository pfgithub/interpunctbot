import Info from "../Info";
import * as d from "discord-api-types/v10";
import { SampleMessage } from "./buttons";

type GameID = string & { __is_game_id?: undefined };

export type HandleInteractionResponse<T> =
	| {
			// InteractionHandled<T>
			kind: "update_state";
			state: T;
	  }
	| {
			kind: "error";
			msg: string;
	  }
	| {
			kind: "other";
			handler: (info: Info) => Promise<void>;
	  }
	| {
			kind: "async";
			handler: (info: Info) => Promise<HandleInteractionResponse<T>>;
	  }
	| {
			kind: "reply_hidden";
			response: SampleMessage;
	  }
	| {
			kind: "replace_content";
			content: SampleMessage;
	  }
	| {
			kind: "modal";
			modal: d.APIModalInteractionResponseCallbackData;
	  };

export type CreateOpts = { author_id: string };
type HandleInteractionOpts<T> = {
	state: T;
	key_name: string;
	author_id: string;
	info: Info;
	ikey: IKey;
};
export interface Game<T> {
	kind: GameKind;
	// init: (opts: CreateOpts) => T;
	render: (state: T, key: (a: string) => string, info: Info) => SampleMessage;
	handleInteraction: (
		opts: HandleInteractionOpts<T>,
	) => HandleInteractionResponse<T>;
}
interface GameInit<T, O extends unknown[]> {
	init: (...args: O) => T;
}

export type IKey = { game_id: GameID; kind: GameKind; stage: number };

type GameKind =
	| "TTT" // tic tac toe
	| "CG" // circlegame
	| "PS2" // paper soccer
	| "CALC" // calculator
	| "UTTT" // ultimate tic tac toe
	| "C4" // connect 4
	| "CHK" // checkers
	| "PANL" // panel
	| "ITTT" // infinite tic tac toe
	| "BTTL" // battleship
	| "GOI"; // goigame

export { GameID, GameInit, GameKind, HandleInteractionOpts };
