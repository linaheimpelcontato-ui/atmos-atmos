import { describe, expect, it, vi } from "vitest";

const files = [
  "produtos/cachoeiras/almecegas-i-e-ii--sao-bento/almecegas-i-e-ii--sao-bento-2.jpg",
  "produtos/cachoeiras/almecegas-i-e-ii--sao-bento/almecegas-i-e-ii--sao-bento-1.jpg",
  "produtos/cachoeiras/agua-fria/agua-fria-1.jpg",
];
vi.mock("@/lib/r2", () => ({
  r2: { list: vi.fn(async (folder: string) => files.filter(k => k.startsWith(folder.toLowerCase() + "/")).map(Key => ({ Key }))) },
}));

import { fetchStorageImages } from "./useStorageImages";

describe("fotos do produto com apelido de pasta (decisão #48)", () => {
  it("acha as fotos do Almécegas pelo código do produto", async () => {
    const urls = await fetchStorageImages("CACHOEIRAS", "almecegas-sao-bento");
    expect(urls).toHaveLength(2);
    expect(decodeURIComponent(urls[0])).toContain("almecegas-i-e-ii--sao-bento-1.jpg");
  });
  it("produto sem apelido continua igual", async () => {
    const urls = await fetchStorageImages("CACHOEIRAS", "agua-fria");
    expect(urls).toHaveLength(1);
  });
});
