import { describe, expect, test } from "vitest";
import { http, HttpResponse } from "msw";
import {
  AtProtoError,
  AtProtoHandleNotFoundError,
  AtProtoHttpError,
  AtProtoIdentityError,
  createClient,
  isRetryableError,
} from "../src/index.ts";
import {
  DID,
  HANDLE,
  PDS,
  dohAnswers,
  mockDoh,
  setupMockRepo,
} from "./_setup.ts";

const { server, seedRepo } = setupMockRepo();

describe("resolve a handle", () => {
  test("resolves a handle from its DNS TXT record over DoH", async () => {
    seedRepo();
    server.use(
      dohAnswers(HANDLE),
      http.get(
        `https://${HANDLE}/.well-known/atproto-did`,
        () => new HttpResponse(null, { status: 404 }),
      ),
    );
    const client = createClient({ handleResolver: null });
    await expect(client.resolve({ repo: HANDLE })).resolves.toEqual({
      did: DID,
      pds: PDS,
      handle: HANDLE,
    });
  });

  test("falls back to .well-known when DNS has no did= record", async () => {
    // seedRepo serves https://<handle>/.well-known/atproto-did.
    seedRepo();
    server.use(mockDoh({}));
    const client = createClient({ handleResolver: null });
    await expect(client.resolve({ repo: HANDLE })).resolves.toEqual({
      did: DID,
      pds: PDS,
      handle: HANDLE,
    });
  });

  test("falls back to .well-known when the DoH transport fails", async () => {
    seedRepo();
    server.use(
      http.get("https://cloudflare-dns.com/dns-query", () =>
        HttpResponse.error(),
      ),
    );
    const client = createClient({ handleResolver: null });
    await expect(client.resolve({ repo: HANDLE })).resolves.toEqual({
      did: DID,
      pds: PDS,
      handle: HANDLE,
    });
  });

  test("two did= TXT records are ambiguous, not a coin flip", async () => {
    seedRepo();
    const dnsDids = [
      "did:plc:aaaaaaaaaaaaaaaaaaaaaaaa",
      "did:plc:bbbbbbbbbbbbbbbbbbbbbbbb",
    ];
    for (const did of dnsDids) {
      server.use(
        http.get(`https://plc.directory/${encodeURIComponent(did)}`, () =>
          HttpResponse.json({
            id: did,
            alsoKnownAs: [`at://${HANDLE}`],
            service: [
              {
                id: "#atproto_pds",
                type: "AtprotoPersonalDataServer",
                serviceEndpoint: PDS,
              },
            ],
          }),
        ),
      );
    }
    server.use(
      mockDoh({
        [`_atproto.${HANDLE}`]: dnsDids.map((did) => `did=${did}`),
      }),
    );
    const client = createClient({ handleResolver: null });
    // Falls through to .well-known, which the repo mock answers honestly.
    await expect(client.resolve({ repo: HANDLE })).resolves.toEqual({
      did: DID,
      pds: PDS,
      handle: HANDLE,
    });
  });

  test("rejects handles that are not hostnames", async () => {
    const client = createClient({ handleResolver: null });
    await expect(
      client.resolve({ repo: "not a handle/../evil" }),
    ).rejects.toMatchObject({
      name: "AtProtoInvalidHandleError",
      handle: "not a handle/../evil",
    });
  });

  test("classifies a handle with no DNS or well-known claim as not found", async () => {
    server.use(
      mockDoh({}),
      http.get(
        `https://${HANDLE}/.well-known/atproto-did`,
        () => new HttpResponse(null, { status: 404 }),
      ),
    );
    const client = createClient({ handleResolver: null });
    await expect(client.resolve({ repo: HANDLE })).rejects.toMatchObject({
      name: "AtProtoHandleNotFoundError",
      handle: HANDLE,
    });
  });

  test("classifies failed DNS and well-known transports as transient", async () => {
    server.use(
      http.get("https://cloudflare-dns.com/dns-query", () =>
        HttpResponse.error(),
      ),
      http.get(`https://${HANDLE}/.well-known/atproto-did`, () =>
        HttpResponse.error(),
      ),
    );
    const client = createClient({ handleResolver: null });
    const error = await client
      .resolve({ repo: HANDLE })
      .catch((caught) => caught);
    expect(error).toBeInstanceOf(AtProtoIdentityError);
    expect(isRetryableError(error)).toBe(true);
  });

  test("one handle's failed transport does not leak into the next lookup", async () => {
    const OTHER_HANDLE = "other.fujocoded.test";
    server.use(
      http.get("https://cloudflare-dns.com/dns-query", ({ request }) =>
        new URL(request.url).searchParams.get("name") === `_atproto.${HANDLE}`
          ? HttpResponse.error()
          : HttpResponse.json({ Status: 3, Answer: [] }),
      ),
      http.get(`https://${HANDLE}/.well-known/atproto-did`, () =>
        HttpResponse.error(),
      ),
      http.get(
        `https://${OTHER_HANDLE}/.well-known/atproto-did`,
        () => new HttpResponse(null, { status: 404 }),
      ),
    );
    const client = createClient({ handleResolver: null });
    const firstError = await client
      .resolve({ repo: HANDLE })
      .catch((caught) => caught);
    expect(firstError).toBeInstanceOf(AtProtoIdentityError);
    expect(isRetryableError(firstError)).toBe(true);
    await expect(client.resolve({ repo: OTHER_HANDLE })).rejects.toMatchObject({
      name: "AtProtoHandleNotFoundError",
      handle: OTHER_HANDLE,
    });
  });

  test.each(["plcDirectory", "dohEndpoint", "handleResolver"])(
    "a %s that is not a URL fails when the client is made, not retryable",
    (option) => {
      const make = () =>
        option === "dohEndpoint"
          ? createClient({ handleResolver: null, dohEndpoint: "not a url" })
          : createClient({ [option]: "not a url" });
      expect(make).toThrow(AtProtoError);
      expect(make).toThrow(option);
      try {
        make();
      } catch (error) {
        expect(isRetryableError(error)).toBe(false);
      }
    },
  );

  test("an error body with only a message keeps the message", async () => {
    server.use(
      http.get(`https://plc.directory/${encodeURIComponent(DID)}`, () =>
        HttpResponse.json({ message: "DID not registered" }, { status: 404 }),
      ),
    );
    const client = createClient({ handleResolver: null });
    const error = await client.resolve({ repo: DID }).catch((caught) => caught);
    expect(error).toBeInstanceOf(AtProtoHttpError);
    expect(error).toMatchObject({ status: 404, xrpcError: undefined });
    expect(error.message).toContain("DID not registered");
  });

  test("a DID with an uppercase prefix is refused, not lowercased into a valid one", async () => {
    seedRepo();
    const client = createClient({ handleResolver: null });
    await expect(
      client.resolve({ repo: DID.replace("did:plc:", "DID:PLC:") }),
    ).rejects.toThrow(AtProtoError);
  });

  test.each([
    ["a redirect", 301],
    ["a 403", 403],
  ])(
    "%s from the well-known file is no claim, not an outage",
    async (_label, status) => {
      server.use(
        mockDoh({}),
        http.get(
          `https://${HANDLE}/.well-known/atproto-did`,
          () =>
            new HttpResponse(null, {
              status,
              headers:
                status === 301 ? { location: "https://elsewhere.test/" } : {},
            }),
        ),
      );
      const client = createClient({ handleResolver: null });
      const error = await client
        .resolve({ repo: HANDLE })
        .catch((caught) => caught);
      expect(error).toBeInstanceOf(AtProtoHandleNotFoundError);
      expect(isRetryableError(error)).toBe(false);
    },
  );

  test("uppercase and lowercase handles share one lookup and return the verified identity", async () => {
    seedRepo();
    let lookups = 0;
    server.events.on("request:start", ({ request }) => {
      if (new URL(request.url).hostname === "cloudflare-dns.com") {
        lookups += 1;
      }
    });
    const client = createClient({ handleResolver: null });
    const [upper, lower] = await Promise.all([
      client.resolve({ repo: HANDLE.toUpperCase() }),
      client.resolve({ repo: HANDLE }),
    ]);
    const expected = { did: DID, pds: PDS, handle: HANDLE };
    expect(upper).toEqual(expected);
    expect(lower).toEqual(expected);
    expect(lookups).toBe(1);
  });
});
