// The one test for "a JSON object" when reading unknown JSON (settings files, stored
// settings, Discord payloads): not null and not an array.

/** Whether `v` is a JSON object; its keys are whatever the source sent. */
export function isRecord(v: unknown): v is Record<string, unknown> {
	return typeof v === "object" && v !== null && !Array.isArray(v);
}
