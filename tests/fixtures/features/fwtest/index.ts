// A feature that exists only for the framework's scenario tests
// (tests/scenarios/framework.test.ts): one of each thing the framework does. Tests give it
// to the bot with `extraFeatures: ["test"]` (../index.ts).

import type { ChannelId } from "../../../../src/lib/snowflake";
import {
	arg,
	button,
	command,
	defer,
	element,
	fail,
	gallery,
	labelled,
	layout,
	markup,
	mention,
	message,
	modal,
	reply,
	route,
	slashGroup,
	textInput,
	type Feature,
} from "../../../../src/bot/framework";
import { sleep } from "../../../../src/lib/sleep";

const docs = (description: string) => ({
	description,
	examples: [],
});

const echo = command({
	name: "fwtest echo",
	docs: docs("Repeats a word."),
	args: { word: arg.word({ description: "a word" }) },
	text: { aliases: ["fwtest say"] },
	run: (ctx, { word }) => reply(markup`${word}, said ${ctx.surface}`),
});

const channelCommand = command({
	name: "fwtest channel",
	docs: {
		...docs("Checks permissions in a channel."),
		args: { channel: "{Mention|#channel}", time: "{Duration}" },
	},
	args: {
		channel: arg.channel({ description: "a channel" }),
		time: arg.duration({ description: "a duration" }),
	},
	requires: {
		guild: true,
		runner: ["manage_server"],
		bot: { in: "channel", perms: ["manage_messages"] },
	},
	slash: { name: "fwtest perms channel" },
	run: (ctx, { channel, time }) => reply(markup`<#${channel.id}> ${time}ms`),
});

type CounterState = { count: number; step: number; label: string };
type CounterMsg =
	| { t: "add" }
	| { t: "peek" }
	| { t: "rename" }
	| { t: "name"; value: string }
	| { t: "step"; value: number }
	| { t: "none" };

const STEPS = ["1", "5"];

const counter = element<CounterState, CounterMsg>({
	kind: "FWCOUNT",
	encode(msg) {
		if (msg.t === "name") return ["m"]; // the modal's field is appended
		if (msg.t === "step") return ["s", String(msg.value)];
		return [msg.t[0]!]; // every tag is a non-empty string
	},
	decode([tag, value]) {
		if (tag === "a") return { t: "add" };
		if (tag === "p") return { t: "peek" };
		if (tag === "r") return { t: "rename" };
		if (tag === "m" && value !== undefined) return { t: "name", value };
		if (tag === "s" && value !== undefined && STEPS.includes(value))
			return { t: "step", value: +value };
		if (tag === "n") return { t: "none" };
		return undefined;
	},
	render: (state) => ({
		text: markup`**${state.label}**: ${state.count}`,
		rows: [
			[
				button({ label: "+" + state.step, on: { t: "add" } }),
				button({ label: "Peek", on: { t: "peek" } }),
				button({
					label: "Rename",
					style: "primary",
					on: { t: "rename" },
				}),
			],
			[
				...STEPS.map((s) =>
					button<CounterMsg>({
						label: "Step " + s,
						on: { t: "step", value: +s },
					}),
				),
				// the same message twice: Discord still gets distinct custom_ids
				button({ label: "·", on: { t: "none" } }),
				button({ label: "·", on: { t: "none" } }),
			],
		],
	}),
	update(state, msg) {
		switch (msg.t) {
			case "add":
				return { state: { ...state, count: state.count + state.step } };
			case "peek":
				return {
					response: reply(markup`It's ${state.count}.`, {
						visibility: "private",
					}),
				};
			case "rename":
				return {
					modal: modal({
						title: "Rename",
						items: [
							labelled({
								label: "Name",
								key: "name",
								input: textInput({ value: state.label }),
							}),
						],
						on: { t: "name", value: "" },
					}),
				};
			case "name":
				return {
					state: { ...state, label: msg.value },
					response: reply("Renamed.", { visibility: "private" }),
				};
			case "step":
				return { state: { ...state, step: msg.value } };
			case "none":
				return {};
		}
	},
});

const counterCommand = command({
	name: "fwtest counter",
	docs: docs("Starts a counter."),
	args: {},
	run: (ctx) => counter.create(ctx, { count: 0, step: 1, label: "Count" }),
});

const post = route({
	prefix: "FWPOST",
	requires: { guild: true, runner: ["manage_messages_here"] },
	parse: ([channelId]) =>
		channelId && /^\d+$/.test(channelId)
			? { channelId: channelId as ChannelId }
			: undefined,
	async handle(ctx, { channelId }) {
		await ctx.discord.send(
			channelId,
			message(
				markup`Posted by ${mention({ user: ctx.user.id, ping: false })}`,
			),
		);
		return reply("Posted.", { visibility: "private" });
	},
});

const postCommand = command({
	name: "fwtest post",
	docs: {
		...docs("A button that posts in a channel."),
		args: { channel: "{Mention|#channel}" },
	},
	args: { channel: arg.channel({ description: "where to post" }) },
	requires: { guild: true },
	run: (ctx, { channel }) =>
		reply(
			message("Press to post.", [
				[button({ label: "Post", customId: post.id(channel.id) })],
			]),
		),
});

const failCommand = command({
	name: "fwtest fail",
	docs: docs("Fails."),
	args: {},
	run: () => fail("That didn't work."),
});

const crash = command({
	name: "fwtest crash",
	docs: docs("Throws."),
	args: {},
	run: () => {
		throw new Error("fwtest crash");
	},
});

const throwObject = command({
	name: "fwtest throwobject",
	docs: docs("Throws an object that isn't an Error."),
	args: {},
	// text only: its slash form would change the fixture's registered commands
	slash: false,
	run: () => {
		// eslint-disable-next-line @typescript-eslint/only-throw-error -- what's tested
		throw { code: 5 };
	},
});

const save = command({
	name: "fwtest save",
	docs: docs("Answers with a success marker."),
	args: {},
	run: () => reply("Saved.", { tone: "success" }),
});

const slow = command({
	name: "fwtest slow",
	docs: docs("Answers after thinking."),
	args: {},
	run: () =>
		defer("private", async () => {
			await sleep(50);
			return reply("Done thinking.", { visibility: "private" });
		}),
});

const ping = command({
	name: "fwtest ping",
	docs: { ...docs("Pings a user."), args: { user: "{Mention|@user}" } },
	args: { user: arg.user({ description: "who" }) },
	requires: { guild: true },
	run: (ctx, { user }) =>
		reply(markup`Hello ${mention({ user: user.id, ping: true })}`),
});

/** A picture linked in a reply, for Discord's scan of linked pictures (sensitive.ts). */
export const FWTEST_PICTURE = "https://cdn.example.test/picture.png";

const picture = command({
	name: "fwtest picture",
	docs: docs("Replies with a picture."),
	args: {},
	run: () => reply(layout([gallery([FWTEST_PICTURE])])),
});

export const frameworkTest: Feature = {
	name: "fwtest",
	commands: [
		echo,
		channelCommand,
		counterCommand,
		postCommand,
		failCommand,
		crash,
		throwObject,
		slow,
		save,
		ping,
		picture,
	],
	slashGroups: [
		slashGroup("fwtest", "Framework test commands"),
		slashGroup("fwtest perms", "Permission checks"),
	],
	elements: [counter],
	routes: [post],
};
