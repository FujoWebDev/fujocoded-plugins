/**
 * Vendored from bluesky-social/atproto (MIT):
 *
 *   packages/did (npm `@atproto/did@0.5.6`):
 *     did.ts            `assertDidMsid`
 *     methods/plc.ts    `isDidPlc`
 *     methods/web.ts    `isDidWeb`, `buildDidWebUrl`, `didWebToUrl`
 *     atproto.ts        `isAtprotoDid`, `isAtprotoDidWeb`,
 *                       `isAtprotoPersonalDataServerService`
 *     utils.ts          `matchesIdentifier`
 *     lib/uri.ts        `canParse`
 *   packages/internal/did-resolver (npm `@atproto-labs/did-resolver@0.3.15`):
 *     methods/web.ts    `buildDidWebDocumentUrl`
 *
 * Every local change is marked inline with `// CHANGED:`.
 *
 * In summary:
 *   1. `InvalidDidError` ⇒ `AtprotoIdentityError`.
 *   2. Only the functions this package calls are included; the zod
 *      schemas, assertion variants, and verification-method helpers are
 *      not.
 *   3. Types are inlined from the upstream `.d.ts` files.
 */

// CHANGED: upstream imports, kept for reference.
// import { InvalidDidError } from "./did-error.js";
// import { type Did } from "./did.js";
// CHANGED: the error class is `AtProtoIdentityError` in this package; aliased
// here so the vendored body stays byte-close to upstream.
import { AtProtoIdentityError as AtprotoIdentityError } from "../errors.ts";

// --------------------------------------------------------------- lib/uri.ts

const canParse: (url: string, base?: string) => boolean =
  URL.canParse?.bind(URL) ??
  ((url, base) => {
    try {
      new URL(url, base);
      return true;
    } catch {
      return false;
    }
  });

// ------------------------------------------------------------------- did.ts

// CHANGED: every `throw new InvalidDidError(input, message)` below is
// `throw invalidDid(input, message)`.
const invalidDid = (did: string, message: string) =>
  new AtprotoIdentityError({ message: `${message}: ${did}` });

/**
 * DID Method-specific identifier check function.
 *
 * Check if the input is a valid DID method-specific identifier, at the
 * position between `start` (inclusive) and `end` (exclusive).
 */
function assertDidMsid(input: string, start = 0, end = input.length): void {
  if (
    !Number.isFinite(end) ||
    !Number.isFinite(start) ||
    end < start ||
    end > input.length
  ) {
    throw new TypeError("Invalid start or end position");
  }
  if (end === start) {
    throw invalidDid(input, `DID method-specific id must not be empty`);
  }

  let c: number;
  for (let i = start; i < end; i++) {
    c = input.charCodeAt(i);

    // Check for frequent chars first
    if (
      (c < 0x61 || c > 0x7a) && // a-z
      (c < 0x41 || c > 0x5a) && // A-Z
      (c < 0x30 || c > 0x39) && // 0-9
      c !== 0x2e && // .
      c !== 0x2d && // -
      c !== 0x5f // _
    ) {
      // Less frequent chars are checked here

      // ":"
      if (c === 0x3a) {
        if (i === end - 1) {
          throw invalidDid(input, `DID cannot end with ":"`);
        }
        continue;
      }

      // pct-encoded
      if (c === 0x25) {
        c = input.charCodeAt(++i);
        if ((c < 0x30 || c > 0x39) && (c < 0x41 || c > 0x46)) {
          throw invalidDid(
            input,
            `Invalid pct-encoded character at position ${i}`,
          );
        }

        c = input.charCodeAt(++i);
        if ((c < 0x30 || c > 0x39) && (c < 0x41 || c > 0x46)) {
          throw invalidDid(
            input,
            `Invalid pct-encoded character at position ${i}`,
          );
        }

        // There must always be 2 HEXDIG after a "%"
        if (i >= end) {
          throw invalidDid(
            input,
            `Incomplete pct-encoded character at position ${i - 2}`,
          );
        }

        continue;
      }

      throw invalidDid(input, `Disallowed character in DID at position ${i}`);
    }
  }
}

// ----------------------------------------------------------- methods/plc.ts

// CHANGED: upstream brands with `Did<"plc">`; a template literal type keeps
// the same narrowing without the generic `Did` machinery.
// export type DidPlc = Did<"plc">;
export type DidPlc = `did:plc:${string}`;

const DID_PLC_PREFIX = `did:plc:`;
const DID_PLC_PREFIX_LENGTH = DID_PLC_PREFIX.length;
const DID_PLC_LENGTH = 32;

export function isDidPlc(input: unknown): input is DidPlc {
  // Optimization: equivalent to try/catch around "assertDidPlc"
  if (typeof input !== "string") return false;
  if (input.length !== DID_PLC_LENGTH) return false;
  if (!input.startsWith(DID_PLC_PREFIX)) return false;
  for (let i = DID_PLC_PREFIX_LENGTH; i < DID_PLC_LENGTH; i++) {
    if (!isBase32Char(input.charCodeAt(i))) return false;
  }
  return true;
}

const isBase32Char = (c: number) =>
  (c >= 0x61 && c <= 0x7a) || (c >= 0x32 && c <= 0x37); // [a-z2-7]

// ----------------------------------------------------------- methods/web.ts

// CHANGED: see `DidPlc`.
// export type DidWeb = Did<"web">;
export type DidWeb = `did:web:${string}`;

const DID_WEB_PREFIX = `did:web:`;

/**
 * This function checks if the input is a valid Web DID, as per DID spec.
 */
export function isDidWeb(input: unknown): input is DidWeb {
  // Optimization: make cheap checks first
  if (typeof input !== "string") return false;
  if (!input.startsWith(DID_WEB_PREFIX)) return false;
  if (input.charAt(DID_WEB_PREFIX.length) === ":") return false;

  try {
    assertDidMsid(input, DID_WEB_PREFIX.length);
  } catch {
    return false;
  }

  return canParse(buildDidWebUrl(input));
}

export function didWebToUrl(did: string): URL {
  try {
    return new URL(buildDidWebUrl(did));
  } catch (cause) {
    // CHANGED: `InvalidDidError` ⇒ `AtprotoIdentityError`.
    // throw new InvalidDidError(did, "Invalid Web DID", cause);
    throw new AtprotoIdentityError({
      message: `Invalid Web DID: ${did}`,
      cause,
    });
  }
}

function buildDidWebUrl(did: string): string {
  const hostIdx = DID_WEB_PREFIX.length;
  const pathIdx = did.indexOf(":", hostIdx);
  const hostEnc =
    pathIdx === -1 ? did.slice(hostIdx) : did.slice(hostIdx, pathIdx);
  const host = hostEnc.replaceAll("%3A", ":");
  const path = pathIdx === -1 ? "" : did.slice(pathIdx).replaceAll(":", "/");
  const proto =
    host.startsWith("localhost") &&
    (host.length === 9 || host.charCodeAt(9) === 58) /* ':' */
      ? "http"
      : "https";
  return `${proto}://${host}${path}`;
}

// --------------------------------------------------------------- atproto.ts

/** @see {@link https://atproto.com/specs/did#blessed-did-methods} */
export type AtprotoDid = DidPlc | DidWeb;

/** @see {@link https://atproto.com/specs/did#blessed-did-methods} */
export function isAtprotoDid(input: unknown): input is AtprotoDid {
  return isDidPlc(input) || isAtprotoDidWeb(input);
}

/**
 * @see {@link https://atproto.com/specs/did#blessed-did-methods}
 */
function isAtprotoDidWeb(input: unknown): input is DidWeb {
  if (!isDidWeb(input)) {
    return false;
  }

  if (isDidWebWithPath(input)) {
    return false;
  }

  if (isDidWebWithHttpsPort(input)) {
    return false;
  }

  return true;
}

function isDidWebWithPath(did: string): boolean {
  return did.includes(":", DID_WEB_PREFIX.length);
}

function isLocalhostDid(did: string): boolean {
  return (
    did === "did:web:localhost" ||
    did.startsWith("did:web:localhost:") ||
    did.startsWith("did:web:localhost%3A")
  );
}

function isDidWebWithHttpsPort(did: string): boolean {
  if (isLocalhostDid(did)) return false;

  const pathIdx = did.indexOf(":", DID_WEB_PREFIX.length);
  const hasPort =
    pathIdx === -1
      ? // No path component, check if there's a port separator anywhere after
        // the "did:web:" prefix
        did.includes("%3A", DID_WEB_PREFIX.length)
      : // There is a path component; if there is an encoded colon *before* it,
        // then there is a port number
        did.lastIndexOf("%3A", pathIdx) !== -1;

  return hasPort;
}

// CHANGED: upstream uses the DID document as `this`; here the document id
// is an explicit argument so the function works with plain record guards.
// export function isAtprotoPersonalDataServerService(
//   this: DidDocument,
//   service: Service,
// ): service is Service & { type: "AtprotoPersonalDataServer"; serviceEndpoint: string } {
//   return (
//     service?.type === "AtprotoPersonalDataServer" &&
//     typeof service.serviceEndpoint === "string" &&
//     canParse(service.serviceEndpoint) &&
//     matchesIdentifier(this.id, "atproto_pds", service.id)
//   );
// }
// CHANGED: `type` is `unknown` so services whose `type` is a list still type-check.
export function isAtprotoPersonalDataServerService(
  documentId: string,
  service: { id?: string; type?: unknown; serviceEndpoint?: unknown },
): service is { id: string; type: string; serviceEndpoint: string } {
  return (
    service?.type === "AtprotoPersonalDataServer" &&
    typeof service.serviceEndpoint === "string" &&
    canParse(service.serviceEndpoint) &&
    typeof service.id === "string" &&
    matchesIdentifier(documentId, "atproto_pds", service.id)
  );
}

// ----------------------------------------------------------------- utils.ts

function matchesIdentifier(
  did: string,
  id: string,
  candidate: string,
): boolean {
  // optimized implementation of:
  // return candidate === `#${id}` || candidate === `${did}#${id}`
  return candidate.charCodeAt(0) === 35 // '#'
    ? candidate.length === id.length + 1 && candidate.endsWith(id)
    : candidate.length === id.length + 1 + did.length &&
        candidate.charCodeAt(did.length) === 35 && // '#'
        candidate.startsWith(did) &&
        candidate.endsWith(id);
}

// ------------------------------------- @atproto-labs/did-resolver methods/web.ts

/**
 * @see {@link https://datatracker.ietf.org/doc/html/rfc8615}
 * @see {@link https://w3c-ccg.github.io/did-method-web/#create-register}
 */
export function buildDidWebDocumentUrl(did: string): URL {
  const url = didWebToUrl(did); // Will throw if the DID is invalid

  // Note: DID cannot end with an `:`, so they cannot end with a `/`. This is
  // true unless when there is no path at all, in which case the URL
  // constructor will set the pathname to `/`.
  // https://w3c-ccg.github.io/did-method-web/#read-resolve
  if (url.pathname === "/") {
    return new URL(`/.well-known/did.json`, url);
  } else {
    return new URL(`${url.pathname}/did.json`, url);
  }
}
