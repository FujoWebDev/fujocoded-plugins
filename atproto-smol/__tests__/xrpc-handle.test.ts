import { describe, expect, test } from "vitest";
import { http, HttpResponse } from "msw";
import {
  AtProtoHttpError,
  createClient,
  isRetryableError,
} from "../src/index.ts";
import {
  DID,
  DOH_ENDPOINT,
  HANDLE,
  HANDLE_RESOLVER,
  PDS,
  setupMockRepo,
} from "./_setup.ts";

const { server, seedRepo } = setupMockRepo();

describe("XRPC handle resolution", () => {
  test("by default, asks Bluesky's AppView and skips DNS", async () => {
    // seedRepo serves the AppView's resolveHandle.
    seedRepo();
    let dohHits = 0;
    server.events.on("request:start", ({ request }) => {
      if (request.url.startsWith(DOH_ENDPOINT)) {
        dohHits += 1;
      }
    });
    const client = createClient();
    await expect(client.resolve({ repo: HANDLE })).resolves.toEqual({
      did: DID,
      pds: PDS,
      handle: HANDLE,
    });
    expect(dohHits).toBe(0);
  });

  test("resolves a handle through an XRPC service when configured", async () => {
    const resolver = "https://resolver.fujocoded.test/custom";
    const repo = seedRepo();
    server.use(repo.identity.resolveHandle(resolver));
    const requests: string[] = [];
    server.events.on("request:match", ({ request }) => {
      const url = new URL(request.url);
      if (url.pathname.endsWith("/xrpc/com.atproto.identity.resolveHandle")) {
        requests.push(url.origin + url.pathname);
      }
    });

    const client = createClient({ handleResolver: resolver });
    await expect(client.resolve({ repo: HANDLE })).resolves.toEqual({
      did: DID,
      pds: PDS,
      handle: HANDLE,
    });
    expect(requests).toEqual([
      `${resolver}/xrpc/com.atproto.identity.resolveHandle`,
    ]);
  });

  test.each([
    ["a redirect", 302],
    ["a non-JSON 400", 400],
    ["a 403", 403],
  ])(
    "%s from the XRPC handle resolver is not worth retrying",
    async (_label, status) => {
      server.use(
        http.get(
          `${HANDLE_RESOLVER}/xrpc/com.atproto.identity.resolveHandle`,
          () =>
            new HttpResponse("<html>nope</html>", {
              status,
              headers:
                status === 302 ? { location: "https://elsewhere.test/" } : {},
            }),
        ),
      );
      const client = createClient({ handleResolver: HANDLE_RESOLVER });
      const error = await client
        .resolve({ repo: HANDLE })
        .catch((caught) => caught);
      expect(error).toBeInstanceOf(AtProtoHttpError);
      expect(error).toMatchObject({ status });
      expect(isRetryableError(error)).toBe(false);
    },
  );

  test("a 400 the XRPC handle resolver does not explain is a final answer", async () => {
    server.use(
      http.get(
        `${HANDLE_RESOLVER}/xrpc/com.atproto.identity.resolveHandle`,
        () =>
          HttpResponse.json(
            { error: "InvalidRequest", message: "Error: handle must be valid" },
            { status: 400 },
          ),
      ),
    );
    const client = createClient({ handleResolver: HANDLE_RESOLVER });
    const error = await client
      .resolve({ repo: HANDLE })
      .catch((caught) => caught);
    expect(error).toBeInstanceOf(AtProtoHttpError);
    expect(error).toMatchObject({ status: 400, xrpcError: "InvalidRequest" });
    expect(isRetryableError(error)).toBe(false);
  });
});
