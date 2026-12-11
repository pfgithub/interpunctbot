import * as paneleditor from "./paneleditor";
import * as itttgame from "./infinite_tictactoe";
import * as battleshipgame from "./battleship";
import { GOIGame } from "../goi";
import { Game, GameKind } from "../../../lib/gameTypes";
import { TTTGame } from "./ttt";
import { CGGame } from "./circlegame";
import { Calculator } from "./calculator";
import { CheckersGame, Conn4Game, PSGame, UTTTGame } from "./gamelibgames";

const games: { [key in GameKind]: Game<any> } = {
	TTT: TTTGame,
	CG: CGGame,
	PS2: PSGame,
	CALC: Calculator,
	UTTT: UTTTGame,
	C4: Conn4Game,
	CHK: CheckersGame,
	PANL: paneleditor.PanelEditor,
	ITTT: itttgame.ITTTGame,
	BTTL: battleshipgame.BattleshipGame,
	GOI: GOIGame,
};

export { games };
