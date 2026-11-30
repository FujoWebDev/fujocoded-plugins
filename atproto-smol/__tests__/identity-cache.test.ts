import { describe, expect, test, vi } from "vitest";
import { http, HttpResponse } from "msw";
import { AtProtoHttpError, createClient } from "../src/index.ts";
import { DID, HANDLE, PDS, setupMockRepo } from "./_setup.ts";

const { server, seedRepo } = setupMockRepo();

describe("resolve abort sharing", () => {
  test.each([
    { sibling: "without a signal", signal: undefined },
    { sibling: "with its own signal", signal: new AbortController().signal },
  ])(
    "aborting leaves a sibling $sibling waiting on the same lookup",
    async ({ signal }) => {
      seedRepo();
      const client = createClient();
      const controller = new AbortController();
      const first = client.resolve({ repo: DID, signal: controller.signal });
      const second = client.resolve({ repo: DID, signal });
      controller.abort();
      await expect(first).rejects.toBe(controller.signal.reason);
      await expect(second).resolves.toEqual({
        did: DID,
        pds: PDS,
        handle: HANDLE,
      });
    },
  );

  test("when every caller aborts, the next call looks up again", async () => {
    seedRepo();
    const client = createClient();
    const controller = new AbortController();
    const first = client.resolve({ repo: DID, signal: controller.signal });
    controller.abort();
    await expect(first).rejects.toThrow();
    await expect(client.resolve({ repo: DID })).resolves.toEqual({
      did: DID,
      pds: PDS,
      handle: HANDLE,
    });
  });
});

describe("identity cache", () => {
  test("caches identity per client and evicts failures", async () => {
    seedRepo();
    let plcHits = 0;
    server.use(
      http.get(`https://plc.directory/${encodeURIComponent(DID)}`, () => {
        plcHits += 1;
        if (plcHits === 1) {
          return HttpResponse.json({ message: "nope" }, { status: 500 });
        }
        return HttpResponse.json({
          id: DID,
          service: [
            {
              id: "#atproto_pds",
              type: "AtprotoPersonalDataServer",
              serviceEndpoint: PDS,
            },
          ],
        });
      }),
    );
    const client = createClient();
    await expect(client.resolve({ repo: DID })).rejects.toThrow(
      AtProtoHttpError,
    );
    // Failure evicted: the retry re-fetches and succeeds. This document
    // claims no handle, so none comes back.
    await expect(client.resolve({ repo: DID })).resolves.toEqual({
      did: DID,
      pds: PDS,
    });
    // Success cached: no further PLC hits.
    await client.resolve({ repo: DID });
    expect(plcHits).toBe(2);
  });

  test("with identityTtlMs, a lookup is repeated once it expires", async () => {
    seedRepo();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(0);
    let plcHits = 0;
    server.events.on("request:start", ({ request }) => {
      if (new URL(request.url).hostname === "plc.directory") {
        plcHits += 1;
      }
    });
    const client = createClient({ identityTtlMs: 1000 });

    await client.resolve({ repo: DID });
    vi.setSystemTime(999);
    await client.resolve({ repo: DID });
    expect(plcHits).toBe(1);
    vi.setSystemTime(1000);
    await expect(client.resolve({ repo: DID })).resolves.toEqual({
      did: DID,
      pds: PDS,
      handle: HANDLE,
    });
    expect(plcHits).toBe(2);
    vi.useRealTimers();
  });

  test("without identityTtlMs, a lookup is repeated after an hour", async () => {
    seedRepo();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(0);
    let plcHits = 0;
    server.events.on("request:start", ({ request }) => {
      if (new URL(request.url).hostname === "plc.directory") {
        plcHits += 1;
      }
    });
    const client = createClient();

    await client.resolve({ repo: DID });
    vi.setSystemTime(60 * 60_000 - 1);
    await client.resolve({ repo: DID });
    expect(plcHits).toBe(1);
    vi.setSystemTime(60 * 60_000);
    await client.resolve({ repo: DID });
    expect(plcHits).toBe(2);
    vi.useRealTimers();
  });
});
