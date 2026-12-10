import { pingUsers } from "../../mentions";
import { setEditInterval } from "../../editInterval";
import { perr } from "../../..";
import Info from "../../Info";

export { setEditInterval };

export function createTimer(
	...timerSpecs: [number, () => Promise<void>][]
): { reset: () => void, end: () => void, over: () => Promise<void> } {
	let overCB: (() => void) | undefined;
	const timers: NodeJS.Timeout[] = [];
	let timersCompleted = 0;
	const endTimers = () => {
		timersCompleted = 0;
		timers.forEach(timer => clearTimeout(timer));
	};
	const updateTimers = () => {
		endTimers();
		timerSpecs.forEach(([time, cb]) => {
			timers.push(
				setTimeout(() => {
					timersCompleted++;
					perr(cb(), "timer");
					if (timersCompleted === timerSpecs.length) {
						overCB && overCB();
					}
				}, time),
			);
		});
	};
	updateTimers();
	return {
		reset: () => {
			updateTimers();
		},
		end: () => {
			endTimers();
			overCB && overCB();
		},
		over: () =>
			new Promise(r => {
				if (overCB)
					throw new Error("multiple things waiting on timer end");
				overCB = () => {
					r();
					overCB = undefined;
				};
			}),
	};
}

export async function getTwoPlayers(
	initial: string[],
	gameName: string,
	/*requireApprobalBeforeStart*/ info: Info,
): Promise<[string, string] | undefined> {
	const playersInGame: string[] = initial;
	{
		const startTime = new Date().getTime();
		const getJoinMessageText = () =>
			`${info.message.author.toString()} has started a game of ${gameName}.
> (${`${playersInGame.length}`}/2) ${playersInGame
	.map(pl => `<@${pl}>`)
	.join(", ")}
> React <:j:455896379210989568> to join. (${`${60 -
				Math.floor(
				    (new Date().getTime() - startTime) / 1000,
				)}`}s left)`;

		// pings the host and the players who joined
		const joinMentions = () => pingUsers(info.message.author.id, ...playersInGame);
		const joinRequestMessage = await info.channel.send({
			content: getJoinMessageText(),
			allowedMentions: joinMentions(),
		});

		const updateMessage = () =>
			joinRequestMessage.edit({content: getJoinMessageText(), allowedMentions: joinMentions()});

		const handleReactions = info.handleReactions(
			joinRequestMessage,
			async (reaction, user) => {
				if (reaction.emoji.name !== "➕") {
					return;
				}
				if (playersInGame.length < 2) {
					if (!playersInGame.includes(user.id)) {
						playersInGame.push(user.id);
						if (playersInGame.length === 2) {
							// start game
							handleReactions.end();
						}
					}
				}
			},
		);

		await joinRequestMessage.react("➕");

		const editInterval = setEditInterval(async () => {
			await updateMessage();
		});

		const tempt = setTimeout(() => {
			perr(updateMessage(), "updating join message 2");
			handleReactions.end();
		}, 60000);
		await handleReactions.done;
		clearTimeout(tempt);
		editInterval.end();
		await joinRequestMessage.delete();

		if (playersInGame.length !== 2) {
			await info.error(`Not enough players to start game.`);
			return;
		}
	}
	return playersInGame as [string, string];
}
