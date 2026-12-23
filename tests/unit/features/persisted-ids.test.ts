// The ids each feature's components and timers are stored under, in one table: element
// kinds and route prefixes are in the custom_ids of messages already posted, and timed-event
// kinds in stored rows, so a renamed one breaks what is out there. Rename one only with an
// alias that still reads the old id; a new one is added here.

import { expect, it } from "vitest";
import type { Bot } from "../../../src/bot/app";
import { featureList } from "../../../src/bot/features/list";

it("element kinds, route prefixes and timed-event kinds, by feature", () => {
	const features = featureList({} as Bot);
	const table = Object.fromEntries(
		features.map((f) => [
			f.name,
			[
				...(f.elements ?? []).map((e) => `element ${e.kind}`),
				...(f.retiredElements ?? []).map((e) => `retired ${e.kind}`),
				...(f.routes ?? []).map((r) => `route ${r.prefix}`),
				...(f.timedEvents ?? []).map((e) => `timer ${e.kind}`),
			].join(", "),
		]),
	);
	expect(table).toMatchInlineSnapshot(`
		{
		  "autoban": "element AUTOBAN, route AUTOBAN_UNBAN, route AUTOBAN_BAN, route AUTOBAN_UNWORD, route AUTOBAN_READD",
		  "autodelete": "element AUTODELETE",
		  "channels": "route PURGE, route SLOWMODE, timer PURGE_RESULT",
		  "custom-commands": "element CUSTOMCMDS, route SAVEREPLY, route ANSWERREPLY",
		  "debug": "route boo_btn, route boo_pick, route TESTSAFEMODE",
		  "emoji": "element EMOJI",
		  "fun": "route REMINDCANCEL, route REMINDUNDO, route REMINDDROP, route REMINDPAGE, route REMINDSNOOZE, route REMINDMSG, route MINESNEW, timer send_pm, timer remind_snooze, timer remind_canceled",
		  "games": "element TTT, element CG, element PS2, element CALC, element UTTT, element C4, element CHK, element ITTT, element BTTL, element BSG, element BSB, element GOI, element RPS, element PLAY, element GFF, route GAME, route fancylib, route TRIVIA, route TRIVIA_AGAIN, timer GAME_LOBBY_EXPIRY",
		  "help": "element HELP, route ONBOARD_HELP, route ONBOARD_SETTINGS, route HELP_PAGE",
		  "logging": "",
		  "msgtools": "element SEND_AGAIN, route SENDMSG, route EDITMSG",
		  "panels": "element PANEL_BUILD, element ROLE_PICK, retired PANL, route GRANTROLE, route PICKROLES, route ERROR_PERMS, route UNSUPPORTED, route CONFIRM, route NONE",
		  "pinbottom": "element PINBOTTOM",
		  "quickrank": "element QUICKRANK, element QUICKRANK_GIVE, route QUICKRANK_TICKET, route QUICKRANK_PICK",
		  "settings": "element SETTINGS, element SETTINGSGEN, route SETTINGS_AREA",
		  "speedrun": "element SPEEDRUN, route SPEEDRUN",
		  "styles": "element STYLESPANEL, element STYLESERRORS, route STYLES",
		  "tickets": "element TICKET_DISABLE, element TICKETS, route CREATETICKET, route TICKET_CLOSE, route TICKET_CLAIM, route TICKET_REOPEN, route TICKET_KEEPOPEN, timer ticket_autoclose, timer ticket_autoclose_warn, timer ticket_delete",
		  "welcome": "element MEMBERMSGS, route MEMBERMSGEDIT",
		}
	`);
});
