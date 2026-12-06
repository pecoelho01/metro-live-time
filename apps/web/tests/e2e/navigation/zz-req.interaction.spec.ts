import { test } from "../fixtures/test";
import { writeFileSync } from "node:fs";
test("req", async ({ page }) => {
  const rows: string[] = [];
  page.on("requestfinished", async (r) => {
    const s = await r.sizes().catch(() => null);
    const u = new URL(r.url());
    if (u.host.startsWith("127.0.0.1")) rows.push(`${r.resourceType()} ${u.pathname}${u.search ? "?rsc" : ""} ${r.headers()["next-router-segment-prefetch"] ?? ""} ${s?.responseBodySize ?? "?"}`);
  });
  await page.goto("/lisboa");
  await page.waitForTimeout(1500);
  writeFileSync("/private/tmp/claude-501/-Users-pecoelhoo--t3-worktrees-MetroLiveTime-perf-navigation-instant-a53a5b19b399d750/f9639fb7-2ee7-468a-b8b9-d4952a4283d7/scratchpad/req-" + process.env.TAG + ".txt", rows.join("\n"));
});
