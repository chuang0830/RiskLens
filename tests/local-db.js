import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getPlatformProxy } from "wrangler";
export async function localDatabase() {
  const path = mkdtempSync(join(tmpdir(), "risklens-d1-"));
  execFileSync(
    "node_modules/.bin/wrangler",
    [
      "d1",
      "migrations",
      "apply",
      "risklens-app",
      "--local",
      "--persist-to",
      path,
    ],
    { stdio: ["ignore", "pipe", "pipe"] },
  );
  const proxy = await getPlatformProxy({ persist: { path: join(path, "v3") } });
  return proxy;
}
