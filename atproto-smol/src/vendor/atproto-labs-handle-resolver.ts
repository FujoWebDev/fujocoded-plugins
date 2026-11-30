/**
 * Vendored from bluesky-social/atproto, `packages/internal/handle-resolver`
 * (npm `@atproto-labs/handle-resolver@0.4.11`, MIT). Folded in from:
 *
 *   internal-resolvers/dns-handle-resolver.ts
 *   internal-resolvers/well-known-handler-resolver.ts
 *   atproto-doh-handle-resolver.ts
 *   atproto-handle-resolver.ts
 *   xrpc-handle-resolver.ts
 *
 *  Every local change is marked inline with `// CHANGED:`.
 *  In summary:
 *
 *   1. `HandleResolverError` ⇒ `AtprotoIdentityTransportError`
 *   2. `isAtprotoDid` comes from the vendored `./atproto-did.ts`.
 *   3. The zod error schema in the XRPC resolver is a hand-written guard.
 *   4. `resolveTxt` receives the abort signal so DoH lookups cancel.
 *   5. A well-known `404` is "no claim" (`null`, no `onError`) instead of
 *      an operational failure, so callers can tell not-found from outage.
 *      So are a redirect and any other 4xx except 408 and 429.
 *   6. The XRPC resolver refuses redirects, error statuses, and any 400
 *      other than "Unable to resolve handle" with an `AtProtoHttpError`,
 *      so only 5xx and 429 read as worth retrying.
 *   7. Types are inlined from the upstream `.d.ts` files.
 */

// CHANGED: upstream imports, kept for reference.
// import { isAtprotoDid, type AtprotoDid } from "@atproto/did";
// import { z } from "zod";
// import { HandleResolverError } from "./handle-resolver-error.js";
// CHANGED: the error class is `AtProtoIdentityTransportError` in this
// package; aliased here so the vendored body stays byte-close to upstream.
import {
  AtProtoHttpError,
  AtProtoIdentityTransportError as AtprotoIdentityTransportError,
} from "../errors.ts";
// CHANGED: the XRPC URL rule lives in `../xrpc.ts` so every XRPC call in
// this package builds its URL the same way.
import { isRedirect, isXrpcError, xrpcUrl } from "../xrpc.ts";
import { isAtprotoDid } from "./atproto-did.ts";

// ---------------------------------------------------------------- types.ts

/** @see {@link https://atproto.com/specs/did#blessed-did-methods} */
export type ResolvedHandle = null | string;

export type ResolveHandleOptions = {
  signal?: AbortSignal;
  noCache?: boolean;
};

export interface HandleResolver {
  /**
   * @returns the DID that corresponds to the given handle, or `null` if no
   * DID is found. `null` should only be returned if no unexpected behavior
   * occurred during the resolution process.
   * @throws Error if the resolution method fails due to an unexpected error,
   * or if the resolution is aborted ({@link ResolveHandleOptions}).
   */
  resolve(
    handle: string,
    options?: ResolveHandleOptions,
  ): Promise<ResolvedHandle>;
}

export type HandleResolverErrorContext = {
  /**
   * Which resolver raised the error. Only the well-known HTTP resolver
   * reports through `onError`: it is the only strategy that swallows
   * failures (returning `null`), so it is the only one whose errors would
   * otherwise be invisible.
   */
  resolver: "well-known";
  handle: string;
};

export type HandleResolverErrorHandler = (
  err: unknown,
  context: HandleResolverErrorContext,
) => void;

/** @see {@link https://atproto.com/specs/did#blessed-did-methods} */
function isResolvedHandle(value: unknown): value is ResolvedHandle {
  // CHANGED: `isAtprotoDid` is the vendored copy, not `@atproto/did`.
  return value === null || isAtprotoDid(value);
}

// ---------------------------------- internal-resolvers/dns-handle-resolver.ts

// CHANGED: upstream `resolveTxt` takes only the hostname; we add options to carry
// the abort signal through to the DoH fetch.
// export type ResolveTxt = (hostname: string) => Promise<null | string[]>;
export type ResolveTxt = (
  hostname: string,
  options?: ResolveHandleOptions,
) => Promise<null | string[]>;

const SUBDOMAIN = "_atproto";
const PREFIX = "did=";

export class DnsHandleResolver implements HandleResolver {
  constructor(private readonly resolveTxt: ResolveTxt) {}

  async resolve(
    handle: string,
    options?: ResolveHandleOptions,
  ): Promise<ResolvedHandle> {
    // CHANGED: forwards `options` (abort signal) to `resolveTxt`.
    // const results = await this.resolveTxt.call(null, `${SUBDOMAIN}.${handle}`);
    const results = await this.resolveTxt(`${SUBDOMAIN}.${handle}`, options);
    if (!results) return null;

    for (let i = 0; i < results.length; i++) {
      // If the line does not start with "did=", skip it
      if (!results[i]!.startsWith(PREFIX)) continue;

      // Ensure no other entry starting with "did=" follows
      for (let j = i + 1; j < results.length; j++) {
        if (results[j]!.startsWith(PREFIX)) return null;
      }

      // Note: No trimming (to be consistent with spec)
      const did = results[i]!.slice(PREFIX.length);

      // Invalid DBS record
      return isResolvedHandle(did) ? did : null;
    }

    return null;
  }
}

// --------------------------- internal-resolvers/well-known-handler-resolver.ts

export type WellKnownHandleResolverOptions = {
  /** @default `globalThis.fetch` */
  fetch?: typeof globalThis.fetch;
  /**
   * Optional observability hook, invoked when resolution fails for a
   * non-abort reason (network error, non-2xx response, redirect, etc.). The
   * resolver still returns `null` per its contract; this only exposes the
   * cause for logging, telemetry, or surfacing a specific failure to end
   * users.
   */
  onError?: HandleResolverErrorHandler;
};

export class WellKnownHandleResolver implements HandleResolver {
  protected readonly fetch: typeof globalThis.fetch;
  protected readonly onError?: HandleResolverErrorHandler;

  constructor(options?: WellKnownHandleResolverOptions) {
    this.fetch = options?.fetch ?? globalThis.fetch;
    this.onError = options?.onError;
  }

  async resolve(
    handle: string,
    options?: ResolveHandleOptions,
  ): Promise<ResolvedHandle> {
    const url = new URL("/.well-known/atproto-did", `https://${handle}`);

    try {
      // CHANGED: `redirect: "error"` ⇒ `"manual"`, so a redirect is seen
      // here instead of rejecting like a network failure.
      const response = await this.fetch.call(null, url, {
        cache: options?.noCache ? "no-cache" : undefined,
        signal: options?.signal,
        redirect: "manual",
      });

      // CHANGED: a missing well-known file is the absence of a claim, not a
      // failure of the transport that would have carried one. Upstream routes
      // every non-2xx through `onError`. A redirect or another 4xx (bar 408
      // and 429, which are worth retrying) is the same: the domain answered
      // and made no claim.
      const noClaim =
        isRedirect(response) ||
        (response.status >= 400 &&
          response.status < 500 &&
          response.status !== 408 &&
          response.status !== 429);
      if (noClaim) {
        return null;
      }

      // A non-2xx response (e.g. 5xx upstream, 4xx misconfigured endpoint)
      // is not a resolution success, but fetch() does not throw on it. Route
      // it through the same catch path so an onError handler sees
      // operational failures, not just transport-level errors.
      if (!response.ok) {
        // CHANGED: `HandleResolverError` ⇒ `AtprotoIdentityTransportError`.
        // throw new HandleResolverError(
        //   `Resolver returned HTTP ${response.status} for ${url.origin}/.well-known/atproto-did`,
        // );
        throw new AtprotoIdentityTransportError({
          message: `Resolver returned HTTP ${response.status} for ${url.origin}/.well-known/atproto-did`,
        });
      }

      const text = await response.text();
      const firstLine = text.split("\n")[0]!.trim();

      if (isResolvedHandle(firstLine)) return firstLine;

      return null;
    } catch (err) {
      // If the abort signal fired, propagate that to the caller. Otherwise
      // the request failed for a reason that prevents resolution (network
      // error, 5xx, redirect, etc.). We still return null per the resolver
      // contract, but expose the cause through onError so callers can tell
      // "no .well-known endpoint exists" apart from operational failures.
      options?.signal?.throwIfAborted();

      // Observational only: a throwing handler must not change the return
      // contract, so isolate it in its own catch.
      if (this.onError) {
        try {
          this.onError(err, { resolver: "well-known", handle });
        } catch {
          // Ignore errors from the observability handler.
        }
      }

      return null;
    }
  }
}

// ------------------------------------------------ atproto-handle-resolver.ts

export type AtprotoHandleResolverOptions = WellKnownHandleResolverOptions & {
  resolveTxt: ResolveTxt;
  resolveTxtFallback?: ResolveTxt;
};

const noop = () => {};

/**
 * Implementation of the official ATPROTO handle resolution strategy.
 * This implementation relies on two primitives:
 * - HTTP Well-Known URI resolution (requires a `fetch()` implementation)
 * - DNS TXT record resolution (requires a `resolveTxt()` function)
 */
export class AtprotoHandleResolver implements HandleResolver {
  private readonly httpResolver: WellKnownHandleResolver;
  private readonly dnsResolver: DnsHandleResolver;
  private readonly dnsResolverFallback?: DnsHandleResolver;

  constructor(options: AtprotoHandleResolverOptions) {
    this.httpResolver = new WellKnownHandleResolver(options);
    this.dnsResolver = new DnsHandleResolver(options.resolveTxt);
    this.dnsResolverFallback = options.resolveTxtFallback
      ? new DnsHandleResolver(options.resolveTxtFallback)
      : undefined;
  }

  async resolve(
    handle: string,
    options?: ResolveHandleOptions,
  ): Promise<ResolvedHandle> {
    options?.signal?.throwIfAborted();

    const abortController = new AbortController();
    const { signal } = abortController;
    options?.signal?.addEventListener("abort", () => abortController.abort(), {
      signal,
    });

    const wrappedOptions = { ...options, signal };

    try {
      const dnsPromise = this.dnsResolver.resolve(handle, wrappedOptions);
      const httpPromise = this.httpResolver.resolve(handle, wrappedOptions);

      // Prevent uncaught promise rejection
      httpPromise.catch(noop);

      const dnsRes = await dnsPromise;
      if (dnsRes) return dnsRes;

      signal.throwIfAborted();

      const res = await httpPromise;
      if (res) return res;

      signal.throwIfAborted();

      return this.dnsResolverFallback?.resolve(handle, wrappedOptions) ?? null;
    } finally {
      // Cancel pending requests, and remove "abort" listener on incoming
      // signal
      abortController.abort();
    }
  }
}

// -------------------------------------------- atproto-doh-handle-resolver.ts

export type AtprotoDohHandleResolverOptions = Omit<
  AtprotoHandleResolverOptions,
  "resolveTxt" | "resolveTxtFallback"
> & {
  dohEndpoint: string | URL;
};

type Answer = {
  name: string;
  type: number;
  data: string;
  TTL: number;
};

type Result = {
  Status: number;
  Answer?: Answer[];
};

/**
 * Resolver for DNS-over-HTTPS (DoH) handles. Only works with servers
 * supporting Google Flavoured "application/dns-json" queries.
 *
 * @see {@link https://developers.google.com/speed/public-dns/docs/doh/json}
 * @see {@link https://developers.cloudflare.com/1.1.1.1/encryption/dns-over-https/make-api-requests/dns-json/}
 */
export function dohResolveTxtFactory({
  dohEndpoint,
  fetch = globalThis.fetch,
}: AtprotoDohHandleResolverOptions): ResolveTxt {
  // CHANGED: takes `options` and forwards its abort signal to the fetch.
  // return async (hostname) => {
  return async (hostname, options) => {
    const url = new URL(dohEndpoint);
    url.searchParams.set("type", "TXT");
    url.searchParams.set("name", hostname);

    const response = await fetch(url, {
      method: "GET",
      headers: { accept: "application/dns-json" },
      redirect: "follow",
      // CHANGED: `signal` added so the DoH lookup can be aborted.
      signal: options?.signal,
    });

    try {
      const contentType = response.headers.get("content-type")?.trim();
      if (!response.ok) {
        const message = contentType?.startsWith("text/plain")
          ? await response.text()
          : `Failed to resolve ${hostname}`;
        // CHANGED: `HandleResolverError` ⇒ `AtprotoIdentityTransportError`
        // here and in every throw below.
        // CHANGED: upstream line kept for reference.
        // throw new HandleResolverError(message);
        throw new AtprotoIdentityTransportError({ message });
      } else if (contentType?.match(/application\/(dns-)?json/i) == null) {
        // CHANGED: upstream line kept for reference.
        // throw new HandleResolverError("Unexpected response from DoH server");
        throw new AtprotoIdentityTransportError({
          message: "Unexpected response from DoH server",
        });
      }

      const result = asResult(await response.json());
      return result.Answer?.filter(isAnswerTxt).map(extractTxtData) ?? null;
    } finally {
      // Make sure to always cancel the response body as some engines (Node)
      // do not do this automatically.
      // https://undici.nodejs.org/#/?id=garbage-collection
      if (response.bodyUsed === false) {
        // Handle rejection asynchronously
        void response.body?.cancel().catch(onCancelError);
      }
    }
  };
}

function onCancelError(err: unknown) {
  if (!(err instanceof DOMException) || err.name !== "AbortError") {
    console.error("An error occurred while cancelling the response body:", err);
  }
}

function isResult(result: unknown): result is Result {
  if (typeof result !== "object" || result === null) return false;
  if (!("Status" in result) || typeof result.Status !== "number") return false;
  if ("Answer" in result && !isArrayOf(result.Answer, isAnswer)) return false;
  return true;
}

function asResult(result: unknown): Result {
  if (isResult(result)) return result;
  // CHANGED: upstream line kept for reference.
  // throw new HandleResolverError("Invalid DoH response");
  throw new AtprotoIdentityTransportError({ message: "Invalid DoH response" });
}

function isArrayOf<T>(
  value: unknown,
  predicate: (v: unknown) => v is T,
): value is T[] {
  return Array.isArray(value) && value.every(predicate);
}

function isAnswer(answer: unknown): answer is Answer {
  return (
    typeof answer === "object" &&
    answer !== null &&
    "name" in answer &&
    typeof answer.name === "string" &&
    "type" in answer &&
    typeof answer.type === "number" &&
    "data" in answer &&
    typeof answer.data === "string" &&
    "TTL" in answer &&
    typeof answer.TTL === "number"
  );
}

function isAnswerTxt(answer: Answer): answer is Answer & { type: 16 } {
  return answer.type === 16;
}

function extractTxtData(answer: Answer & { type: 16 }): string {
  return answer.data.replace(/^"|"$/g, "").replace(/\\"/g, '"');
}

// --------------------------------------------------- xrpc-handle-resolver.ts

export type XrpcHandleResolverOptions = {
  /** @default `globalThis.fetch` */
  fetch?: typeof globalThis.fetch;
};

// CHANGED: upstream's `xrpcErrorSchema` (zod) is the `isXrpcError` guard in
// `../xrpc.ts`, shared with every other XRPC call in this package. That
// guard treats `error` as optional (as `@atproto/xrpc` does); the checks
// below compare `error` by value, so a missing one never matches.
// export const xrpcErrorSchema = z.object({
//   error: z.string(),
//   message: z.string().optional(),
// });

export class XrpcHandleResolver implements HandleResolver {
  /** URL of the XRPC service (typically the AppView). */
  protected readonly serviceUrl: URL;
  protected readonly fetch: typeof globalThis.fetch;

  constructor(service: string | URL, options?: XrpcHandleResolverOptions) {
    this.serviceUrl = new URL(service);
    this.fetch = options?.fetch ?? globalThis.fetch;
  }

  async resolve(
    handle: string,
    options?: ResolveHandleOptions,
  ): Promise<ResolvedHandle> {
    // CHANGED: `new URL("/xrpc/...", this.serviceUrl)` ⇒ the shared `xrpcUrl`.
    const url = xrpcUrl({
      service: this.serviceUrl,
      method: "com.atproto.identity.resolveHandle",
      params: { handle },
    });

    // CHANGED: `redirect: "error"` ⇒ `"manual"`, and statuses other than
    // 200 and 400 are refused before the body is read, so a redirect or a
    // 403 page is an `AtProtoHttpError` rather than a retryable failure.
    const response = await this.fetch.call(null, url, {
      cache: options?.noCache ? "no-cache" : undefined,
      signal: options?.signal,
      redirect: "manual",
    });
    if (isRedirect(response) || (!response.ok && response.status !== 400)) {
      throw new AtProtoHttpError({
        message: `${url.pathname} failed (${response.status})`,
        status: response.status,
      });
    }

    // CHANGED: a non-JSON 400 still carries a final HTTP status.
    const payload: unknown = await response.json().catch((cause: unknown) => {
      options?.signal?.throwIfAborted();
      if (response.status === 400 && cause instanceof SyntaxError) return null;
      throw cause;
    });

    // The response should either be
    // - 400 Bad Request with { error: 'InvalidRequest', message: 'Unable to resolve handle' }
    // - 200 OK with { did: NonNullable<ResolvedHandle> }
    // Any other response is considered unexpected behavior an should throw
    // an error.

    if (response.status === 400) {
      // CHANGED: guard instead of `xrpcErrorSchema.safeParse`.
      // const { error, data } = xrpcErrorSchema.safeParse(payload);
      // if (error) {
      //   throw new HandleResolverError(
      //     `Invalid response from resolveHandle method: ${error.message}`,
      //     { cause: error },
      //   );
      // }
      // if (
      //   data.error === "InvalidRequest" &&
      //   data.message === "Unable to resolve handle"
      // ) {
      //   return null;
      // }
      if (
        isXrpcError(payload) &&
        payload.error === "InvalidRequest" &&
        payload.message === "Unable to resolve handle"
      ) {
        return null;
      }
      // CHANGED: any other 400 is the service's final answer, so it is an
      // `AtProtoHttpError` (not worth retrying) carrying the XRPC error name.
      throw new AtProtoHttpError({
        message: `${url.pathname} failed (400)`,
        status: 400,
        xrpcError: isXrpcError(payload) ? payload.error : undefined,
      });
    }

    if (!response.ok) {
      // CHANGED: upstream line kept for reference.
      // throw new HandleResolverError("Invalid status code from resolveHandle method");
      throw new AtprotoIdentityTransportError({
        message: "Invalid status code from resolveHandle method",
      });
    }

    // CHANGED: upstream reads `payload?.did` untyped; this narrows `unknown`.
    // const value = payload?.did;
    const value =
      typeof payload === "object" && payload !== null && "did" in payload
        ? payload.did
        : undefined;

    if (!isResolvedHandle(value)) {
      // CHANGED: upstream line kept for reference.
      // throw new HandleResolverError("Invalid DID returned from resolveHandle method");
      throw new AtprotoIdentityTransportError({
        message: "Invalid DID returned from resolveHandle method",
      });
    }

    return value;
  }
}
