// A feature that exists only for the framework's scenario tests
// (tests/scenarios/framework.test.ts): one of each thing the framework does. Tests give it
// to the bot with `extraFeatures: ["test"]` (../index.ts).

import {
	arg,
	button,
	command,
	defer,
	element,
	fail,
	labelled,
	md,
	mention,
	message,
	modal,
	reply,
	route,
	slashGroup,
	textInput,
	type Feature,
} from "../../../../src/bot/framework";

const docs = (usage: string, description: string) => ({
	usage,
	description,
	examples: [],
});

const echo = command({
	name: "fwtest echo",
	docs: docs("fwtest echo {Required|word}", "Repeats a word."),
	args: { word: arg.word({ description: "a word" }) },
	text: { aliases: ["fwtest say"] },
	run: (ctx, { word }) => reply(md`${word}, said ${ctx.surface}`),
});

const channelCommand = command({
	name: "fwtest channel",
	docs: docs(
		"fwtest channel {Required|{Channel|channel}} {Required|{Duration}}",
		"Checks permissions in a channel.",
	),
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
	run: (ctx, { channel, time }) => reply(md`<#${channel.id}> ${time}ms`),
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
		text: md`**${state.label}**: ${state.count}`,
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
					response: reply(md`It's ${state.count}.`, {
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
	docs: docs("fwtest counter", "Starts a counter."),
	args: {},
	run: (ctx) => counter.create(ctx, { count: 0, step: 1, label: "Count" }),
});

const post = route({
	prefix: "FWPOST",
	requires: { guild: true, runner: ["manage_messages_here"] },
	parse: ([channelId]) =>
		channelId && /^\d+$/.test(channelId) ? { channelId } : undefined,
	async handle(ctx, { channelId }) {
		await ctx.discord.send(
			channelId,
			message(
				md`Posted by ${mention({ user: ctx.user.id, ping: false })}`,
			),
		);
		return reply("Posted.", { visibility: "private" });
	},
});

const postCommand = command({
	name: "fwtest post",
	docs: docs(
		"fwtest post {Required|{Channel|channel}}",
		"A button that posts in a channel.",
	),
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
	docs: docs("fwtest fail", "Fails."),
	args: {},
	run: () => fail("That didn't work."),
});

const fancyFail = command({
	name: "fwtest fancyfail",
	docs: docs("fwtest fancyfail", "Fails in the fancy error style."),
	args: {},
	run: () => fail("That didn't work."),
});

const crash = command({
	name: "fwtest crash",
	docs: docs("fwtest crash", "Throws."),
	args: {},
	run: () => {
		throw new Error("fwtest crash");
	},
});

const save = command({
	name: "fwtest save",
	docs: docs("fwtest save", "Answers with a success marker."),
	args: {},
	run: () => reply("Saved.", { tone: "success" }),
});

const slow = command({
	name: "fwtest slow",
	docs: docs("fwtest slow", "Answers after thinking."),
	args: {},
	run: () =>
		defer("private", async () => {
			await new Promise((r) => setTimeout(r, 50));
			return reply("Done thinking.", { visibility: "private" });
		}),
});

const ping = command({
	name: "fwtest ping",
	docs: docs("fwtest ping {Required|{Atmention|user}}", "Pings a user."),
	args: { user: arg.user({ description: "who" }) },
	requires: { guild: true },
	run: (ctx, { user }) =>
		reply(md`Hello ${mention({ user: user.id, ping: true })}`),
});

export const frameworkTest: Feature = {
	name: "fwtest",
	commands: [
		echo,
		channelCommand,
		counterCommand,
		postCommand,
		failCommand,
		fancyFail,
		crash,
		slow,
		save,
		ping,
	],
	slashGroups: [
		slashGroup("fwtest", "Framework test commands"),
		slashGroup("fwtest perms", "Permission checks"),
	],
	elements: [counter],
	routes: [post],
};
