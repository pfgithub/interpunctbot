import * as nr from "../NewRouter";
import { promises as fs } from "fs";
import Database from "../Database";
import { statePath } from "../paths";

nr.globalCommand(
	"/help/test/test",
	"test",
	{
		usage: "test",
		description: "Test the bot",
		examples: [],
		perms: {},
	},
	nr.list(),
	async ([], info) => {
		await info.success(
			`it works! This is the default webpage for this web server.`,
		);
	},
);

nr.globalCommand(
	"/help/test/success",
	"success",
	{
		usage: "success",
		description:
			"{Emoji|success} succeed. Note that success may return failure if it is passed any arguments.",
		examples: [],
		perms: {},
	},
	nr.list(),
	async ([], info) => {
		await info.success(`success`);
	},
);

nr.globalCommand(
	"/help/test/error",
	"error",
	{
		usage: "error",
		description: "{Emoji|failure} Error :(",
		examples: [],
		perms: {},
	},
	nr.list(),
	async ([], info) => {
		await info.error(`failure`);
	},
);

nr.globalCommand(
	"/help/test/warn",
	"warn",
	{
		usage: "warn",
		description: "{Emoji|warning} warn :(",
		examples: [],
		perms: {},
	},
	nr.list(),
	async ([], info) => {
		await info.warn(`warning`);
	},
);

nr.globalCommand(
	"/help/test/warn/eventually",
	"warn eventually",
	{
		usage: "warn eventually",
		description: "{Emoji|warning} warn :(",
		examples: [],
		perms: {},
	},
	nr.list(),
	async ([], info) => {
		await info.typing();
		await new Promise((r) => setTimeout(r, 5000));
		await info.warn(`warning`);
	},
);

nr.globalCommand(
	"/help/test/crash",
	"crash",
	{
		usage: "crash",
		description: "Crash the bot",
		examples: [
			{
				in: `ip!crash`,
				out: `@you, {Emoji|failure} An internal error occured while running this command. Error code: {Code|8oywx5uxsi}`,
			},
		],
		perms: {},
	},
	nr.list(),
	async ([]) => {
		throw new Error("Crash command used");
	},
);

nr.globalCommand(
	"/help/owner/restart",
	"restart",
	{
		usage: "restart",
		description: "restart the shard",
		examples: [],
		perms: { runner: ["bot_owner"] },
	},
	nr.list(),
	async ([], info) => {
		const msg = await info.message.channel.send(
			"<a:loading:682804438783492139> Restarting...",
		);
		await fs.writeFile(
			statePath(".restarting"),
			msg.channel + ":" + msg.id + ":" + new Date().getTime(),
			"utf-8",
		);
		process.exit(0);
	},
);

nr.globalCommand(
	"/help/owner/setautodeletelimit",
	"setautodeletelimit",
	{
		usage: "setautodeletelimit [guild_id] [new_limit]",
		description: "setautodeletelimit",
		examples: [],
		perms: { runner: ["bot_owner"] },
	},
	nr.list(nr.a.word(), nr.a.number()),
	async ([guild_id, new_limit], info) => {
		const db_v = new Database(guild_id);
		await db_v.getOrLoadData();
		const old_limit = await db_v.getAutodeleteLimit();
		await db_v.setAutodeleteLimit(new_limit);
		return await info.success(
			"Autodelete limit for [" +
				guild_id +
				"] updated from [" +
				old_limit +
				"] to [" +
				new_limit +
				"]",
		);
	},
);

// nr.globalCommand(
// 	"/help/owner/querydb",
// 	"querydb",
// 	{
// 		usage: "querydb",
// 		description: "",
// 		examples: [],
// 	},
// 	nr.passthroughArgs,
// 	async ([cmd], info) => {
// 		if (!Info.theirPerm.owner(info)) return;
// 		// select COUNT(id) from guilds;
// 		// select COUNT(id) from guilds where welcome is not null;
// 		// select * from guilds where id = '431534524324132';
// 	},
// );

// nr.globalCommand(
// 	"/help/owner/threadoptin",
// 	"threadoptin",
// 	{
// 		usage: "threadoptin",
// 		description: "threadoptin",
// 		examples: [],
// 		perms: {raw_message: true},
// 	},
// 	nr.list(),
// 	async ([], info) => {
// 		await (info.message.client as any).api.guilds(info.guild.id!).threads["bot-opt-in"].post();
// 		return await info.success("I've opted in the guild!");
// 	}
// );
// ~~was checking if I could get around the member limit requirement~~

// let stateful_handlers = {
// 	start(...a: any[]) {},
// 	register(...a: any[]) {},
// };
// stateful_handlers.register(
// 	"permessage",
// 	// ok the idea:
// 	// a flow like this
// 	//    React [reaction] to join
// 	// and a 60s countdown
// 	// huh the 60s countdown part makes this uuh
// 	// not as doable
// 	// because timedevents is completely broken on production
// 	() => {

// 	},
// );

// nr.globalCommand(
// 	"/help/owner/permessage",
// 	"permessage",
// 	{
// 		usage: "permessage",
// 		description: "permessage test",
// 		examples: [],
// 		perms: {},
// 	},
// 	nr.passthroughArgs,
// 	async ([cmd], info) => {
// 		stateful_handlers.start(info, "permessage");
// 	}
// );

// const timing_handlers = {
// 	register(..._: any[]) {},
// 	start(..._: any[]) {},
// };

// timing_handlers.register("pmUser", () => {

// });

// nr.globalCommand(
// 	"/help/owner/remindme2",
// 	"remindme2",
// 	{
// 		usage: "remindme2",
// 		description: "remindme2",
// 		examples: [],
// 		perms: {},
// 	},
// 	nr.passthroughArgs,
// 	async ([cmd], info) => {
// 		timing_handlers.start("pmUser");
// 	},
// );
