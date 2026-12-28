// Snapshot the manager source so imports resolve against this package alone.
import { cpSync, rmSync } from "node:fs";
const shared = new URL("./.shared", import.meta.url);
rmSync(shared, { recursive: true, force: true });
cpSync(new URL("../frontend/src", import.meta.url), shared, { recursive: true });
