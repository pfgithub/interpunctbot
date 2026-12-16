// Where the edge's sockets are, for the edge and the bot processes alike.
import path from "path";
import type { EdgeSocketName } from "./protocol";

/**
 * The socket `name` ("rest", "gateway") in the edge's socket directory: a unix socket
 * `<dir>/<name>.sock`. Node on Windows has no unix socket paths, only named pipes, so
 * there it is the pipe of the same path (`\\?\pipe\<dir>\<name>.sock`). Production runs
 * on Linux; Windows is for running the tests and the docs examples.
 */
export function edgeSocketPath(dir: string, name: EdgeSocketName): string {
	return process.platform === "win32"
		? path.win32.join("\\\\?\\pipe", dir, name + ".sock")
		: path.join(dir, name + ".sock");
}
