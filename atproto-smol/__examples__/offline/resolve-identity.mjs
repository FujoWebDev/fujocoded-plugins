import assert from "node:assert/strict";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { useMockAtprotoRepo } from "@fujocoded/msw-atproto";
import {
  AtProtoHandleNotFoundError,
  AtProtoHttpError,
  AtProtoInvalidHandleError,
  createClient,
  isRetryableError,
} from "@fujocoded/atproto-smol";

const DID = "did:plc:bobatanfujocodedtest2345";
const PDS = "https://pds.fujocoded.com";
const HANDLE = "bobatan.fujocoded.com";
const UNCLAIMED = "unclaimed.fujocoded.com";
const DOWN = "did:plc:offlinedirectorydown2345";

const server = setupServer();
server.listen({ onUnhandledRequest: "error" });

server.use(
  // DoH answers with the account's _atproto TXT record (Cloudflare JSON shape).
  http.get("https://cloudflare-dns.com/dns-query", ({ request }) => {
    const name = new URL(request.url).searchParams.get("name");
    const known = name === `_atproto.${HANDLE}`;
    return HttpResponse.json({
      Status: known ? 0 : 3,
      Answer: known ? [{ name, type: 16, TTL: 300, data: `"did=${DID}"` }] : [],
    });
  }),
  // Nobody else publishes a well-known claim.
  http.get(
    `https://${UNCLAIMED}/.well-known/atproto-did`,
    () => new HttpResponse(null, { status: 404 }),
  ),
  // A PLC directory having a bad day.
  http.get(
    `https://plc.directory/${encodeURIComponent(DOWN)}`,
    () => new HttpResponse(null, { status: 503 }),
  ),
);
useMockAtprotoRepo(server, { did: DID, pds: PDS, handle: HANDLE, records: {} });

try {
  // DNS and well-known only, no AppView.
  const client = createClient({ handleResolver: null });

  assert.deepEqual(await client.resolve({ repo: HANDLE }), {
    did: DID,
    pds: PDS,
    handle: HANDLE,
  });
  assert.deepEqual(await client.resolve({ repo: DID }), {
    did: DID,
    pds: PDS,
    handle: HANDLE,
  });

  await assert.rejects(
    client.resolve({ repo: "not a handle" }),
    AtProtoInvalidHandleError,
  );
  await assert.rejects(
    client.resolve({ repo: UNCLAIMED }),
    AtProtoHandleNotFoundError,
  );
  await assert.rejects(client.resolve({ repo: DOWN }), (error) => {
    assert.ok(error instanceof AtProtoHttpError);
    assert.equal(error.status, 503);
    assert.equal(isRetryableError(error), true);
    return true;
  });

  console.log("atproto-smol offline example: ok");
} finally {
  server.close();
}
