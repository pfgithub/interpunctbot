// The UX style guide's samples (plans/ux-style.md): three
// existing commands answering in the new style, for the owner to compare in the demo
// (`npm run demo -- --ux-samples`). Only the demo and the samples' tests give them to the
// bot (`extraFeatures: ["uxSamples"]`, src/bot/main.ts): the commands keep their names,
// arguments and docs, so registration and help don't change; only their answers do.

import type { Command, Feature } from "../../../src/bot/framework";
import { autodeleteListSample, pageRoute } from "./autodelete-list";
import { prefixSample } from "./prefix";
import { confirmRoute, purgeSample } from "./purge";

const SAMPLES = new Map<string, (original: Command) => Command>([
	["set prefix", prefixSample],
	["purge", purgeSample],
	["autodelete list", autodeleteListSample],
]);

const uxSamples: Feature = {
	name: "uxsamples",
	routes: [confirmRoute, pageRoute],
};

/** `features` with the sampled commands replaced, and the samples' buttons. */
export function extendFeatures(features: Feature[]): Feature[] {
	let replaced = 0;
	const out = features.map((f) => ({
		...f,
		commands: f.commands?.map((c) => {
			const sample = SAMPLES.get(c.name);
			if (!sample) return c;
			replaced++;
			return sample(c);
		}),
	}));
	if (replaced !== SAMPLES.size)
		throw new Error("ux samples: a sampled command is missing");
	return [...out, uxSamples];
}
