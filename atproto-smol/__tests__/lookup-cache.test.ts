import { describe, expect, test } from "vitest";
import { createLookupCache } from "../src/lookup-cache.ts";

describe("createLookupCache", () => {
  test("work that throws before it awaits rejects with its own error and is not kept", async () => {
    const lookups = createLookupCache<string>({
      keepMs: Number.POSITIVE_INFINITY,
    });
    const boom = new Error("boom");
    await expect(
      lookups({
        key: "key",
        run: () => {
          throw boom;
        },
      }),
    ).rejects.toBe(boom);
    await expect(
      lookups({ key: "key", run: async () => "again" }),
    ).resolves.toBe("again");
  });
});
