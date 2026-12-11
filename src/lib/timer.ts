import { perr } from "./errors";

export function createTimer(...timerSpecs: [number, () => Promise<void>][]): {
	reset: () => void;
	end: () => void;
	over: () => Promise<void>;
} {
	let overCB: (() => void) | undefined;
	// end() can run before anyone waits on over() (quickrank: the ✅ arrives before the bot's
	// own ✅ reaction call returns); over() must still resolve then
	let ended = false;
	const timers: NodeJS.Timeout[] = [];
	let timersCompleted = 0;
	const endTimers = () => {
		timersCompleted = 0;
		timers.forEach((timer) => clearTimeout(timer));
		timers.length = 0;
	};
	const updateTimers = () => {
		endTimers();
		timerSpecs.forEach(([time, cb]) => {
			timers.push(
				setTimeout(() => {
					timersCompleted++;
					perr(cb(), "timer");
					if (timersCompleted === timerSpecs.length) {
						ended = true;
						overCB?.();
					}
				}, time),
			);
		});
	};
	updateTimers();
	return {
		reset: () => {
			ended = false;
			updateTimers();
		},
		end: () => {
			endTimers();
			ended = true;
			overCB?.();
		},
		over: () =>
			new Promise((r) => {
				if (overCB)
					throw new Error("multiple things waiting on timer end");
				if (ended) return r();
				overCB = () => {
					r();
					overCB = undefined;
				};
			}),
	};
}
