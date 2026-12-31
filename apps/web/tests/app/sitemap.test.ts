import { describe, expect, it } from "vitest";
import sitemap from "@/app/sitemap";

describe("sitemap", () => {
  it("inclui a página do estado das fontes uma única vez", () => {
    const paths = sitemap().map(({ url }) => new URL(url).pathname);

    expect(paths.filter((path) => path === "/status")).toHaveLength(1);
  });
});
