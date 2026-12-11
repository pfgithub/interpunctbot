import * as paneleditor from "./paneleditor";
import { Game, GameKind } from "../../../lib/gameTypes";

// The game kinds the old click path still handles; the others are elements of the games
// feature (src/bot/features/games), which take their GAME buttons first.
const games: { [key in GameKind]?: Game<any> } = {
	PANL: paneleditor.PanelEditor,
};

export { games };
