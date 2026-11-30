/**
 * Vendored from bluesky-social/atproto, `packages/internal/identity-resolver`
 * (npm `@atproto-labs/identity-resolver@0.4.15`, MIT). Folded in from:
 *
 *   util.ts                       `extractAtprotoHandle`,
 *                                 `extractNormalizedHandle`,
 *                                 `asNormalizedHandle`
 *   atproto-identity-resolver.ts  `AtprotoIdentityResolver`
 *
 * Every local change is marked inline with `// CHANGED:`.
 *
 * In summary:
 *
 *   1. `IdentityResolverError` ⇒ `AtprotoIdentityError`.
 *   2. `HANDLE_INVALID` ⇒ `undefined`: `IdentityInfo.handle` is left out
 *      when the DID document claims no handle or the claimed handle does
 *      not resolve back to the DID.
 *   3. `resolve()` branches on the `did:` prefix rather than
 *      `isAtprotoDid`, and `getDocumentFromDid` asserts the ATProto DID
 *      profile, so a malformed DID is reported as a bad DID rather than
 *      as a bad handle.
 *   4. util's own `normalizeHandle` / `isValidHandle` ⇒ the vendored
 *      `@atproto/syntax` ones, and `getDocumentFromHandle` validates with
 *      `ensureValidHandle` so the typed `AtprotoInvalidHandleError` is
 *      what callers see.
 *   5. Types are inlined from the upstream `.d.ts` files.
 */

// CHANGED: upstream imports, kept for reference.
// import { isAtprotoDid } from "@atproto-labs/did-resolver";
// import { HANDLE_INVALID } from "./constants.js";
// import { IdentityResolverError } from "./identity-resolver-error.js";
// CHANGED: the error class is `AtProtoIdentityError` in this package; aliased
// here so the vendored body stays byte-close to upstream.
import { AtProtoIdentityError as AtprotoIdentityError } from "../errors.ts";
import { isAtprotoDid } from "./atproto-did.ts";
import type {
  DidResolverBase,
  ResolveDidOptions,
  ResolvedDocument,
} from "./atproto-labs-did-resolver.ts";
import type {
  HandleResolver,
  ResolveHandleOptions,
} from "./atproto-labs-handle-resolver.ts";
import {
  ensureValidHandle,
  isValidHandle,
  normalizeHandle,
} from "./atproto-syntax.ts";

// ----------------------------------------------------------------- util.ts

/**
 * Extract the raw, un-validated, Atproto handle from a DID document.
 */
// CHANGED: `DidDocument` ⇒ `ResolvedDocument` (the vendored subset).
// export function extractAtprotoHandle(document: DidDocument): string | undefined {
function extractAtprotoHandle(document: ResolvedDocument): string | undefined {
  if (document.alsoKnownAs) {
    for (const h of document.alsoKnownAs) {
      if (h.startsWith("at://")) {
        // strip off "at://" prefix
        return h.slice(5);
      }
    }
  }
  return undefined;
}

/**
 * Extracts a validated, normalized Atproto handle from a DID document.
 */
// export function extractNormalizedHandle(document: DidDocument): string | undefined {
function extractNormalizedHandle(
  document: ResolvedDocument,
): string | undefined {
  const handle = extractAtprotoHandle(document);
  if (!handle) return undefined;
  return asNormalizedHandle(handle);
}

function asNormalizedHandle(input: string): string | undefined {
  const handle = normalizeHandle(input);
  return isValidHandle(handle) ? handle : undefined;
}

// CHANGED: util's own copies ⇒ the `@atproto/syntax` ones imported above.
// export function normalizeHandle(handle: string): string {
//   return handle.toLowerCase();
// }
//
// export function isValidHandle(handle: string): boolean {
//   return (
//     handle.length > 0 &&
//     handle.length < 254 &&
//     /^([a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/.test(
//       handle,
//     )
//   );
// }

// ------------------------------------------- atproto-identity-resolver.ts

// CHANGED: `noCache` dropped (no cache layer here).
// export type ResolveIdentityOptions = {
//   signal?: AbortSignal;
//   noCache?: boolean;
// };
export type ResolveIdentityOptions = {
  signal?: AbortSignal;
};

// CHANGED: inlined from `identity-resolver.d.ts`; `didDoc` is the vendored
// document subset and `handle` is optional (see header, 2).
// export type IdentityInfo = {
//   did: AtprotoDid;
//   didDoc: DidDocument<AtprotoIdentityDidMethods>;
//   handle: ResolvedHandle | typeof HANDLE_INVALID;
// };
export type IdentityInfo = {
  did: string;
  didDoc: ResolvedDocument;
  /** The document's handle, only when it resolves back to this DID. */
  handle?: string;
};

/**
 * Implementation of the official ATPROTO identity resolution strategy.
 * This implementation relies on two primitives:
 * - DID resolution (using the `DidResolver` interface)
 * - Handle resolution (using the `HandleResolver` interface)
 */
// export class AtprotoIdentityResolver implements IdentityResolver {
export class AtprotoIdentityResolver {
  constructor(
    // CHANGED: `DidResolver<AtprotoIdentityDidMethods>` ⇒ the vendored base.
    // protected readonly didResolver: DidResolver<AtprotoIdentityDidMethods>,
    protected readonly didResolver: DidResolverBase,
    protected readonly handleResolver: HandleResolver,
  ) {}

  // CHANGED: branches on the `did:` prefix (see header, 3).
  // async resolve(input: string, options?: ResolveIdentityOptions): Promise<IdentityInfo> {
  //   return isAtprotoDid(input)
  //     ? this.resolveFromDid(input, options)
  //     : this.resolveFromHandle(input, options);
  // }
  async resolve(
    input: string,
    options?: ResolveIdentityOptions,
  ): Promise<IdentityInfo> {
    return input.startsWith("did:")
      ? this.resolveFromDid(input, options)
      : this.resolveFromHandle(input, options);
  }

  // CHANGED: `did: AtprotoDid` ⇒ `string`; `getDocumentFromDid` checks it.
  // async resolveFromDid(did: AtprotoDid, options?: ResolveDidOptions): Promise<IdentityInfo> {
  async resolveFromDid(
    did: string,
    options?: ResolveDidOptions,
  ): Promise<IdentityInfo> {
    const document = await this.getDocumentFromDid(did, options);

    options?.signal?.throwIfAborted();

    // We will only return the document's handle alias if it resolves to the
    // same DID as the input.
    const handle = extractNormalizedHandle(document);
    const resolvedDid = handle
      ? await this.handleResolver
          .resolve(handle, options)
          .catch(() => undefined) // Ignore errors (temporarily unavailable)
      : undefined;

    return {
      did: document.id,
      didDoc: document,
      // CHANGED: `HANDLE_INVALID` ⇒ `undefined` (see header, 2).
      // handle: handle && resolvedDid === did ? handle : HANDLE_INVALID,
      handle: handle && resolvedDid === did ? handle : undefined,
    };
  }

  async resolveFromHandle(
    handle: string,
    options?: ResolveHandleOptions,
  ): Promise<IdentityInfo> {
    const document = await this.getDocumentFromHandle(handle, options);

    // @NOTE bi-directional resolution enforced in getDocumentFromHandle()

    return {
      did: document.id,
      didDoc: document,
      // CHANGED: `HANDLE_INVALID` ⇒ `undefined` (see header, 2).
      // handle: extractNormalizedHandle(document) || HANDLE_INVALID,
      handle: extractNormalizedHandle(document),
    };
  }

  // async getDocumentFromDid(did: AtprotoDid, options?: ResolveDidOptions): Promise<DidDocument<AtprotoIdentityDidMethods>> {
  //   return this.didResolver.resolve(did, options);
  // }
  async getDocumentFromDid(
    did: string,
    options?: ResolveDidOptions,
  ): Promise<ResolvedDocument> {
    // CHANGED: ATProto blesses exactly two methods, and its did:web profile
    // forbids paths and non-localhost ports; anything else is refused
    // before any network call (upstream does this via the `AtprotoDid`
    // type and `resolve()`'s `isAtprotoDid` branch).
    if (!isAtprotoDid(did)) {
      throw new AtprotoIdentityError({
        message: `Not a supported ATProto DID (did:plc or did:web): ${did}`,
      });
    }
    return this.didResolver.resolve(did, options);
  }

  async getDocumentFromHandle(
    input: string,
    options?: ResolveHandleOptions,
  ): Promise<ResolvedDocument> {
    // CHANGED: `asNormalizedHandle` + `IdentityResolverError` ⇒
    // `ensureValidHandle`, which throws `AtprotoInvalidHandleError` with
    // the handle attached.
    // const handle = asNormalizedHandle(input);
    // if (!handle) {
    //   throw new IdentityResolverError(`Invalid handle "${input}" provided.`);
    // }
    const handle = normalizeHandle(input);
    ensureValidHandle(handle);

    const did = await this.handleResolver.resolve(handle, options);
    if (!did) {
      // CHANGED: `IdentityResolverError` ⇒ `AtprotoIdentityError`.
      // throw new IdentityResolverError(`Handle "${handle}" does not resolve to a DID`);
      throw new AtprotoIdentityError({
        message: `Handle "${handle}" does not resolve to a DID`,
      });
    }

    options?.signal?.throwIfAborted();

    // Note: Not using "return this.resolveDid(did, options)" to make the extra
    // check for the handle in the DID document:
    const document = await this.didResolver.resolve(did, options);

    // Enforce bi-directional resolution
    if (handle !== extractNormalizedHandle(document)) {
      // CHANGED: `IdentityResolverError` ⇒ `AtprotoIdentityError`.
      // throw new IdentityResolverError(
      //   `Did document for "${did}" does not include the handle "${handle}"`,
      // );
      throw new AtprotoIdentityError({
        message: `Did document for "${did}" does not include the handle "${handle}"`,
      });
    }

    return document;
  }
}
