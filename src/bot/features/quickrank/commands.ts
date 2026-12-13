// The old quickrank setup commands (`quickrank add named|time|reaction|provides`,
// `quickrank set role`, `quickrank remove role`, `quickrank list`), replaced by the panel
// (panel.ts): typing one says where it went. Their slash forms are gone; /quickrank is the
// panel.

import { moved } from "../channels/removed";

const NOW =
	"Ranks are set up in one place now: `/quickrank` (or `quickrank`), then **Add a rank**, or **Edit** on a rank to change its names, emoji, time or what it also gives. Who may give ranks is on the panel too.";

export const setupCommands = [
	"quickrank add named",
	"quickrank add time",
	"quickrank add reaction",
	"quickrank add provides",
	"quickrank set role",
	"quickrank remove role",
	"quickrank list",
].map((name) => moved(name, NOW));
