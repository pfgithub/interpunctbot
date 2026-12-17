// The unit tests share their workers' module cache (vitest.config.mts, isolate: false), so
// a worker loads node_modules once. The project's own modules are loaded afresh for each
// file: a file's vi.mock then reaches every module that imports the mocked one, and no
// module state carries over from an earlier file.

import { vi } from "vitest";

vi.resetModules();
