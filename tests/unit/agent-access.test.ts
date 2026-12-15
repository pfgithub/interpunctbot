// scripts/agent/rescue-access.sh runs alone on a rescue system, so it repeats the agent-access
// values nix/agent-access.json holds for agent-access.nix, the host and ssh.sh.
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const shared = JSON.parse(readFileSync("nix/agent-access.json", "utf8")) as {
	port: number;
	pathPrefix: string;
	sessionKey: string;
};
const script = readFileSync("scripts/agent/rescue-access.sh", "utf8");
const value = (name: string) =>
	new RegExp(`^${name}=(.*)$`, "m").exec(script)?.[1];

test("rescue-access.sh has agent-access.json's port, path and session key", () => {
	expect(value("PORT")).toBe(String(shared.port));
	expect(value("TUNNEL_PATH")).toBe(shared.pathPrefix);
	expect(value("AGENT_KEY")).toBe(`'${shared.sessionKey}'`);
});
