// The UX style guide's samples (plans/ux-style.md, plans/progress/ux-phase0.md): four
// existing commands answering in the new style, for the owner to compare in the demo
// (`npm run demo -- --ux-samples`). Only with INTERPUNCT_UX_SAMPLES=1, which nothing but
// the demo and the samples' tests sets: the commands keep their names, arguments and docs,
// so registration and help don't change; only their answers do.

import type { Command, Feature } from "../../framework";
import { autodeleteListSample, pageRoute } from "./autodeleteList";
import { prefixSample } from "./prefix";
import { confirmRoute, purgeSample } from "./purge";
import { rpsCommandSample, rpsSample } from "./rps";

const SAMPLES = new Map<string, (original: Command) => Command>([
	["set prefix", prefixSample],
	["purge", purgeSample],
	["autodelete list", autodeleteListSample],
	["rock_paper_scissors", rpsCommandSample],
]);

const uxSamples: Feature = {
	name: "uxsamples",
	routes: [confirmRoute, pageRoute],
	elements: [rpsSample],
};

/** `features` with the sampled commands replaced, and the samples' buttons. */
export function withUxSamples(features: Feature[]): Feature[] {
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
