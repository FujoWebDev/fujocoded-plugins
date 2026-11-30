import { describe, expect, test } from "vitest";
import { http, HttpResponse } from "msw";
import { createMockRepoIdentity } from "@fujocoded/msw-atproto";
import {
  AtProtoError,
  AtProtoHttpError,
  AtProtoIdentityError,
  createClient,
  isRetryableError,
} from "../src/index.ts";
import { buildDidWebDocumentUrl } from "../src/vendor/atproto-did.ts";
import type { DidDocument } from "../src/vendor/atproto-labs-did-resolver.ts";
import {
  DID,
  HANDLE,
  HANDLE_RESOLVER,
  PDS,
  dohAnswers,
  setupMockRepo,
} from "./_setup.ts";

// DID to DID document to PDS, and the checks along the way.
const { server, seedRepo } = setupMockRepo();

const didDocWithPds = (serviceEndpoint: string) =>
  http.get(`https://plc.directory/${encodeURIComponent(DID)}`, () =>
    HttpResponse.json({
      id: DID,
      service: [
        {
          id: "#atproto_pds",
          type: "AtprotoPersonalDataServer",
          serviceEndpoint,
        },
      ],
    }),
  );

describe("resolve a DID", () => {
  test("resolves a did:plc directly from the PLC directory", async () => {
    seedRepo();
    const client = createClient();
    await expect(client.resolve({ repo: DID })).resolves.toEqual({
      did: DID,
      pds: PDS,
      handle: HANDLE,
    });
  });

  test("keeps a base path on a custom PLC directory URL", async () => {
    server.use(
      http.get(`https://mirror.test/plc/${encodeURIComponent(DID)}`, () =>
        HttpResponse.json({
          id: DID,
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
    const client = createClient({ plcDirectory: "https://mirror.test/plc" });
    await expect(client.resolve({ repo: DID })).resolves.toEqual({
      did: DID,
      pds: PDS,
    });
  });

  test("rejects malformed DID documents at the JSON boundary", async () => {
    server.use(
      http.get(`https://plc.directory/${encodeURIComponent(DID)}`, () =>
        HttpResponse.json({
          id: DID,
          service: [
            {
              id: "#atproto_pds",
              type: "AtprotoPersonalDataServer",
              serviceEndpoint: 42,
            },
          ],
        }),
      ),
    );
    const client = createClient();
    await expect(client.resolve({ repo: DID })).rejects.toThrow(AtProtoError);
  });

  test("refuses a PDS endpoint that is not https", async () => {
    server.use(didDocWithPds("http://pds.fujocoded.test"));
    const client = createClient();
    await expect(client.resolve({ repo: DID })).rejects.toThrow(
      AtProtoIdentityError,
    );
  });

  test.each(["http://localhost:2583", "http://127.0.0.1:2583"])(
    "accepts an http PDS on %s for local development",
    async (pds) => {
      server.use(didDocWithPds(pds));
      const client = createClient();
      await expect(client.resolve({ repo: DID })).resolves.toEqual({
        did: DID,
        pds,
      });
    },
  );

  test("a hostname that merely starts with localhost is not local", async () => {
    server.use(didDocWithPds("http://localhost.evil.test"));
    const client = createClient();
    await expect(client.resolve({ repo: DID })).rejects.toThrow(
      AtProtoIdentityError,
    );
  });

  test("resolves did:web through its did.json document", async () => {
    const webDid = "did:web:boba.fujocoded.test";
    server.use(
      http.get("https://boba.fujocoded.test/.well-known/did.json", () =>
        HttpResponse.json({
          id: webDid,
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
    const client = createClient();
    await expect(client.resolve({ repo: webDid })).resolves.toEqual({
      did: webDid,
      pds: PDS,
    });
  });

  test("rejects unsupported DID methods", async () => {
    const client = createClient();
    await expect(client.resolve({ repo: "did:key:zabc" })).rejects.toThrow(
      AtProtoIdentityError,
    );
  });

  test("does not follow a redirect away from a DID document", async () => {
    // did:web derives its document URL from the domain; a redirect would
    // let that domain hand the identity claim to any other host.
    const webDid = "did:web:boba.fujocoded.test";
    let followedTo = 0;
    server.use(
      http.get("https://boba.fujocoded.test/.well-known/did.json", () =>
        HttpResponse.redirect("https://elsewhere.fujocoded.test/did.json", 302),
      ),
      http.get("https://elsewhere.fujocoded.test/did.json", () => {
        followedTo += 1;
        return HttpResponse.json({ id: webDid, service: [] });
      }),
    );
    const client = createClient();
    // A redirect is the host's deterministic answer, not a network
    // outage, so it must not come back as retryable.
    const request = client.resolve({ repo: webDid });
    await expect(request).rejects.toThrow(AtProtoHttpError);
    await expect(request).rejects.toThrow(/redirected/);
    await expect(request).rejects.not.toSatisfy(isRetryableError);
    expect(followedTo).toBe(0);
  });
});

describe("handle round-trip verification", () => {
  const IMPOSTOR = "impostor.fujocoded.test";

  test("rejects a DID whose document does not claim the handle back", async () => {
    // DNS says impostor.fujocoded.test is DID, but DID's document only
    // ever claimed HANDLE. Trusting DNS alone would hand the impostor
    // somebody else's records.
    seedRepo();
    server.use(
      dohAnswers(IMPOSTOR),
      // DNS and well-known are asked together; the impostor has no file.
      http.get(
        `https://${IMPOSTOR}/.well-known/atproto-did`,
        () => new HttpResponse(null, { status: 404 }),
      ),
    );
    const client = createClient({ handleResolver: null });
    const request = client.resolve({ repo: IMPOSTOR });
    await expect(request).rejects.toThrow(AtProtoIdentityError);
    await expect(request).rejects.toThrow(/does not include the handle/);
  });

  const RESOLVE_HANDLE = `${HANDLE_RESOLVER}/xrpc/com.atproto.identity.resolveHandle`;

  test("a DID's handle is left out when it resolves to somebody else", async () => {
    seedRepo();
    server.use(
      http.get(RESOLVE_HANDLE, () =>
        HttpResponse.json({ did: "did:plc:someoneelseentirely234" }),
      ),
    );
    const client = createClient();
    const identity = await client.resolve({ repo: DID });
    expect(identity).toMatchObject({ did: DID, pds: PDS });
    expect(identity.handle).toBeUndefined();
  });

  test("a DID still resolves when its handle lookup fails, just without the handle", async () => {
    seedRepo();
    server.use(
      http.get(RESOLVE_HANDLE, () =>
        HttpResponse.json({ error: "InternalServerError" }, { status: 500 }),
      ),
    );
    const client = createClient();
    const identity = await client.resolve({ repo: DID });
    expect(identity).toMatchObject({ did: DID, pds: PDS });
    expect(identity.handle).toBeUndefined();
  });

  test("verification also covers the XRPC resolver path", async () => {
    seedRepo();
    const impostor = createMockRepoIdentity({ did: DID, handle: IMPOSTOR });
    server.use(impostor.resolveHandle(HANDLE_RESOLVER));
    const client = createClient({ handleResolver: HANDLE_RESOLVER });
    await expect(client.resolve({ repo: IMPOSTOR })).rejects.toThrow(
      /does not include the handle/,
    );
  });

  test.each([
    ["a mismatched id", "mismatched.fujocoded.test", DID],
    ["no id", "idless.fujocoded.test", undefined],
  ])(
    "rejects a DID document with %s",
    async (_description, host, documentId) => {
      // did:web derives its document URL from the domain, so a site that
      // serves a did.json naming somebody else must not be believed.
      const webDid = `did:web:${host}`;
      const document: DidDocument = {
        service: [
          {
            id: "#atproto_pds",
            type: "AtprotoPersonalDataServer",
            serviceEndpoint: PDS,
          },
        ],
      };
      if (documentId) {
        document.id = documentId;
      }
      server.use(
        http.get(`https://${host}/.well-known/did.json`, () =>
          HttpResponse.json(document),
        ),
      );
      const client = createClient();
      await expect(client.resolve({ repo: webDid })).rejects.toThrow(
        AtProtoIdentityError,
      );
    },
  );
});

describe("did:web", () => {
  test("builder honours percent-encoded ports and path segments", () => {
    // DID-spec level: the builder is method-generic, the ATProto profile
    // below is what refuses ports and paths.
    expect(
      buildDidWebDocumentUrl("did:web:boba.fujocoded.test%3A3000").href,
    ).toBe("https://boba.fujocoded.test:3000/.well-known/did.json");
    expect(
      buildDidWebDocumentUrl("did:web:fujocoded.test:user:bobatan").href,
    ).toBe("https://fujocoded.test/user/bobatan/did.json");
  });

  test.each([
    ["a path", "did:web:fujocoded.test:user:bobatan"],
    ["a port", "did:web:boba.fujocoded.test%3A3000"],
  ])("ATProto profile refuses a did:web with %s", async (_label, did) => {
    const client = createClient();
    await expect(client.resolve({ repo: did })).rejects.toThrow(
      AtProtoIdentityError,
    );
  });

  test("localhost with a port resolves over plain http", async () => {
    const webDid = "did:web:localhost%3A3000";
    server.use(
      http.get("http://localhost:3000/.well-known/did.json", () =>
        HttpResponse.json({
          id: webDid,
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
    const client = createClient();
    await expect(client.resolve({ repo: webDid })).resolves.toEqual({
      did: webDid,
      pds: PDS,
    });
  });

  test("other services may use any shape DID Core allows", async () => {
    const webDid = "did:web:boba.fujocoded.test";
    server.use(
      http.get("https://boba.fujocoded.test/.well-known/did.json", () =>
        HttpResponse.json({
          id: webDid,
          service: [
            {
              id: "#didcomm",
              type: "DIDCommMessaging",
              serviceEndpoint: { uri: "https://boba.fujocoded.test/didcomm" },
            },
            {
              id: "#linked",
              type: ["LinkedDomains"],
              serviceEndpoint: ["https://boba.fujocoded.test"],
            },
            {
              id: "#atproto_pds",
              type: "AtprotoPersonalDataServer",
              serviceEndpoint: PDS,
            },
          ],
        }),
      ),
    );
    const client = createClient();
    await expect(client.resolve({ repo: webDid })).resolves.toEqual({
      did: webDid,
      pds: PDS,
    });
  });

  test("a #atproto_pds endpoint that is not a URL is refused", async () => {
    const webDid = "did:web:boba.fujocoded.test";
    server.use(
      http.get("https://boba.fujocoded.test/.well-known/did.json", () =>
        HttpResponse.json({
          id: webDid,
          service: [
            {
              id: "#atproto_pds",
              type: "AtprotoPersonalDataServer",
              serviceEndpoint: "not a url",
            },
          ],
        }),
      ),
    );
    const client = createClient();
    await expect(client.resolve({ repo: webDid })).rejects.toThrow(
      AtProtoIdentityError,
    );
  });
});
