// Explicit smoke test only. No portfolio, production DB or push credentials.
import { mkdtemp, writeFile, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { getPlatformProxy } from "wrangler";
import { summarize } from "../server/news.js";
const dir = await mkdtemp(join(tmpdir(), "risklens-ai-"));
const configPath = join(dir, "wrangler.json");
const { compatibility_date, ai } = JSON.parse(
  await readFile("wrangler.monitor.json", "utf8"),
);
const items = [
  { title: "Example Corp reports record profit, up 12%" },
  { title: "範例公司將在週五舉行股東會" },
  { title: "Example Corp warns revenue fell 8%" },
];
let proxy;
try {
  await writeFile(
    configPath,
    JSON.stringify({
      name: "risklens-ai-check",
      compatibility_date,
      ai: { ...ai, remote: true },
    }),
  );
  proxy = await getPlatformProxy({
    configPath,
    persist: false,
    remoteBindings: true,
  });
  for (const en of [false, true]) {
    const result = await summarize(
      {
        run: async (...args) => {
          const reply = await proxy.env.AI.run(...args);
          console.log("Usage", reply.usage, reply.response);
          return reply;
        },
      },
      items,
      en,
    );
    console.log(result.map(({ summary, tone }) => ({ summary, tone })));
    assert.deepEqual(
      result.map((r) => r.tone),
      [1, 0, -1],
    );
    for (const r of result)
      assert.equal(/[\u4e00-\u9fff]/u.test(r.summary), !en);
  }
} finally {
  await proxy?.dispose();
  await rm(configPath, { force: true });
  await rm(dir, { recursive: true, force: true });
}
