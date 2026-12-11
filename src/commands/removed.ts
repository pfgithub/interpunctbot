import * as nr from "../NewRouter";

// The removed-command notices are framework commands (src/bot/features/channels/
// removed.ts); the old names of G11's log commands stay here until they're ported.

nr.globalAlias("log download", "downloadLog");
nr.globalAlias("log reset", "resetLog");
