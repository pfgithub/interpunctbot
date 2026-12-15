// The quickrank setup commands that the /quickrank panel (panel.ts) replaces (`quickrank add
// named|time|reaction|provides`, `quickrank set role`, `quickrank remove role`,
// `quickrank list`): typing one says where it went. They have no slash forms.

import { moved } from "../channels/removed";

const NOW =
	"Ranks are set up in one place now: `/quickrank` (or `quickrank`), then **Add a rank**, or **Edit** on a rank to change its names, emoji, time or what it also gives. Who may give ranks is on the panel too.";

export const movedQuickrankCommands = [
	"quickrank add named",
	"quickrank add time",
	"quickrank add reaction",
	"quickrank add provides",
	"quickrank set role",
	"quickrank remove role",
	"quickrank list",
].map((name) => moved(name, NOW));
