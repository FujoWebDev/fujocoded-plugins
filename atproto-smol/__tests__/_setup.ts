import { afterAll, afterEach, beforeAll } from "vitest";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import {
  useMockAtprotoRepo,
  type MockAtprotoRecord,
} from "@fujocoded/msw-atproto";

export const DID = "did:plc:bobatanfujocodedtest2345";
export const HANDLE = "bobatan.fujocoded.test";
export const PDS = "https://pds.fujocoded.test";
export const COLLECTION = "test.fujocoded.rolodex.card";
export const DOH_ENDPOINT = "https://cloudflare-dns.com/dns-query";
export const HANDLE_RESOLVER = "https://public.api.bsky.app";

/**
 * DoH JSON, Google/Cloudflare flavour: TXT answers come back quoted,
 * and a name with no records answers NXDOMAIN (Status 3).
 */
export const mockDoh = (txtRecords: Record<string, string[]>) =>
  http.get(DOH_ENDPOINT, ({ request }) => {
    const name = new URL(request.url).searchParams.get("name") ?? "";
    const records = txtRecords[name] ?? [];
    return HttpResponse.json({
      Status: records.length ? 0 : 3,
      Answer: records.map((data) => ({
        name,
        type: 16,
        TTL: 300,
        data: `"${data}"`,
      })),
    });
  });

/** A DoH server that answers `did=` for one handle and NXDOMAIN for everything else. */
export const dohAnswers = (handle: string) =>
  mockDoh({ [`_atproto.${handle}`]: [`did=${DID}`] });

/** Each HTTP test file owns its server and handler lifecycle. */
export function setupMockRepo() {
  const server = setupServer();

  beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
  afterEach(() => server.resetHandlers());
  afterAll(() => server.close());

  const seedRepo = (
    records: MockAtprotoRecord[] = [
      {
        rkey: "self",
        value: { $type: COLLECTION, name: "Boba-tan", contacts: [] },
      },
    ],
  ): ReturnType<typeof useMockAtprotoRepo> => {
    server.use(dohAnswers(HANDLE));
    const repo = useMockAtprotoRepo(server, {
      did: DID,
      pds: PDS,
      handle: HANDLE,
      records: { [COLLECTION]: records },
    });
    server.use(repo.identity.resolveHandle(HANDLE_RESOLVER));
    return repo;
  };

  return { server, seedRepo };
}
