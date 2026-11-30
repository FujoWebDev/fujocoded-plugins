import {
  AtProtoError,
  AtProtoHandleNotFoundError,
  AtProtoIdentityError,
  AtProtoIdentityTransportError,
} from "./errors.ts";
import { isAtprotoPersonalDataServerService } from "./vendor/atproto-did.ts";
import {
  DidPlcMethod,
  DidResolverBase,
  DidWebMethod,
  type ResolvedDocument,
} from "./vendor/atproto-labs-did-resolver.ts";
import {
  AtprotoHandleResolver,
  XrpcHandleResolver,
  dohResolveTxtFactory,
  type HandleResolver,
  type ResolveTxt,
} from "./vendor/atproto-labs-handle-resolver.ts";
import { AtprotoIdentityResolver } from "./vendor/atproto-labs-identity-resolver.ts";
import { normalizeHandle } from "./vendor/atproto-syntax.ts";
import { parseServiceUrl } from "./xrpc.ts";
import { createLookupCache } from "./lookup-cache.ts";

const DEFAULT_DOH_ENDPOINT = "https://cloudflare-dns.com/dns-query";
const DEFAULT_HANDLE_RESOLVER = "https://public.api.bsky.app";
const DEFAULT_PLC_DIRECTORY = "https://plc.directory";
const DEFAULT_IDENTITY_TTL_MS = 60 * 60_000;

export interface ResolveRequest {
  repo: string;
  signal?: AbortSignal;
}

export interface AtProtoIdentity {
  did: string;
  pds: string;
  /**
   * The account's handle. Undefined if the claimed handle cannot be verified.
   */
  handle?: string;
}

export type IdentityOptions = (
  | {
      /** XRPC handle resolver. Defaults to Bluesky’s public AppView. */
      handleResolver?: string | URL;
      dohEndpoint?: never;
    }
  | {
      /** Look up handles through DNS and their well-known file. */
      handleResolver: null;
      /** DNS-over-HTTPS endpoint for TXT records. Defaults to Cloudflare. */
      dohEndpoint?: string | URL;
    }
) & {
  /** Where `did:plc` documents come from. Defaults to `https://plc.directory`. */
  plcDirectory?: string | URL;
  /**
   * How long to remember a resolved identity before looking it up again.
   * Defaults to one hour.
   */
  identityTtlMs?: number;
};

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * The PDS URL out of a DID document.
 *
 * The document is third-party data, so the URL has to be `https:` before
 * we send anything to it. `http:` is allowed on localhost so a dev PDS
 * still works.
 */
function pdsEndpointOf(doc: ResolvedDocument): string {
  const entry = (doc.service ?? []).find((service) =>
    isAtprotoPersonalDataServerService(doc.id, service),
  );
  if (!entry) {
    throw new AtProtoIdentityError({
      message: `DID document for ${doc.id} has no #atproto_pds service entry`,
    });
  }

  const { protocol, hostname } = new URL(entry.serviceEndpoint);
  const acceptable =
    protocol === "https:" ||
    (protocol === "http:" && LOCAL_HOSTS.has(hostname));
  if (!acceptable) {
    throw new AtProtoIdentityError({
      message: `Expected the PDS for ${doc.id} to be an https: URL, got ${entry.serviceEndpoint}`,
    });
  }
  return entry.serviceEndpoint;
}

/**
 * Handle to DID, with a typed error when it fails.
 *
 * - Upstream reports failures badly in both directions:
 *   - A failed DNS-over-HTTPS lookup throws and ends the whole resolution,
 *     even though the well-known file might still answer.
 *   - A failed well-known fetch is swallowed and comes back as `null`,
 *     the same answer as "no such handle".
 * - Here a DNS failure falls through to the well-known file.
 * - The first failure from either is kept, so the caller gets a retryable
 *   transport error instead of "not found".
 */
function createHandleResolver({
  fetch,
  dohEndpoint,
  handleResolver,
}: {
  fetch: typeof globalThis.fetch;
  dohEndpoint: string | URL;
  handleResolver?: URL;
}): HandleResolver {
  if (handleResolver) {
    const xrpc = new XrpcHandleResolver(handleResolver, { fetch });
    return {
      async resolve(handle, options) {
        let did;
        try {
          did = await xrpc.resolve(handle, options);
        } catch (error) {
          options?.signal?.throwIfAborted();
          if (error instanceof AtProtoError) {
            throw error;
          }
          throw new AtProtoIdentityTransportError({
            message: `Could not resolve ${handle}: the handle resolver request failed`,
            cause: error,
          });
        }
        if (did) {
          return did;
        }
        throw new AtProtoHandleNotFoundError({ handle });
      },
    };
  }

  const doh = dohResolveTxtFactory({
    dohEndpoint: parseServiceUrl({ value: dohEndpoint, label: "dohEndpoint" }),
    fetch,
  });
  return {
    async resolve(handle, options) {
      // Per lookup, not per client: lookups run side by side, and one
      // handle's DNS outage says nothing about the next one.
      let firstFailure: unknown;
      // Upstream gives up when DNS-over-HTTPS fails. We fall through to the
      // well-known file instead, so a DNS outage cannot hide a valid claim.
      const tolerantDoh: ResolveTxt = async (hostname, txtOptions) => {
        try {
          return await doh(hostname, txtOptions);
        } catch (error) {
          txtOptions?.signal?.throwIfAborted();
          firstFailure ??= error;
          return null;
        }
      };
      const directHandleResolver = new AtprotoHandleResolver({
        fetch,
        resolveTxt: tolerantDoh,
        onError: (error) => {
          firstFailure ??= error;
        },
      });

      const did = await directHandleResolver.resolve(handle, options);
      if (did) {
        return did;
      }
      if (firstFailure !== undefined) {
        throw new AtProtoIdentityTransportError({
          message: `Could not resolve ${handle}: a DNS or well-known lookup failed`,
          cause: firstFailure,
        });
      }
      throw new AtProtoHandleNotFoundError({ handle });
    },
  };
}

/**
 * 1. Resolve the handle to a DID, or use the supplied DID.
 * 2. Load the DID document and verify its handle claim when present.
 * 3. Return the DID, PDS endpoint, and verified handle when available.
 */
export function createIdentityResolver({
  fetch,
  dohEndpoint = DEFAULT_DOH_ENDPOINT,
  handleResolver = DEFAULT_HANDLE_RESOLVER,
  plcDirectory = DEFAULT_PLC_DIRECTORY,
  identityTtlMs = DEFAULT_IDENTITY_TTL_MS,
}: IdentityOptions & {
  fetch: typeof globalThis.fetch;
}): (request: ResolveRequest) => Promise<AtProtoIdentity> {
  const resolver = new AtprotoIdentityResolver(
    // DID to DID document: `did:plc` via the PLC directory, `did:web` via `did.json`.
    new DidResolverBase({
      plc: new DidPlcMethod({
        fetch,
        plcDirectoryUrl: parseServiceUrl({
          value: plcDirectory,
          label: "plcDirectory",
        }),
      }),
      web: new DidWebMethod({ fetch }),
    }),
    createHandleResolver({
      fetch,
      dohEndpoint,
      handleResolver:
        handleResolver === null
          ? undefined
          : parseServiceUrl({ value: handleResolver, label: "handleResolver" }),
    }),
  );

  const lookups = createLookupCache<AtProtoIdentity>({
    keepMs: identityTtlMs,
  });
  return ({ repo, signal }) => {
    // This string is both the cache key and what gets resolved.
    //
    // Handles are case-insensitive, so `Boba.test` and `boba.test` are
    // lowercased to share one lookup. DIDs are case-sensitive and must be
    // left alone.
    //
    // The prefix check ignores case on purpose. A DID's prefix has to be a
    // lowercase `did:`, so `DID:plc:...` is not a DID. Left as written it
    // fails as an invalid handle. Lowercasing it would instead turn it into
    // a real DID that resolves and shares that DID's cache entry.
    const key =
      repo.slice(0, 4).toLowerCase() === "did:" ? repo : normalizeHandle(repo);
    return lookups({
      key,
      run: async (shared) => {
        const { didDoc, handle } = await resolver.resolve(key, {
          signal: shared,
        });
        return { did: didDoc.id, pds: pdsEndpointOf(didDoc), handle };
      },
      signal,
    });
  };
}
