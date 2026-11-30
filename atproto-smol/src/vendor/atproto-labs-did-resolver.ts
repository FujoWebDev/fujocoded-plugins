/**
 * Vendored from bluesky-social/atproto, `packages/internal/did-resolver`
 * (npm `@atproto-labs/did-resolver@0.3.15`, MIT). Folded in from:
 *
 *   did-method.ts         `ResolveDidOptions`, `DidMethod`
 *   methods/plc.ts        `DidPlcMethod`
 *   methods/web.ts        `DidWebMethod`
 *   did-resolver-base.ts  `DidResolverBase`
 *
 * (`buildDidWebDocumentUrl`, also from methods/web.ts, already lives in
 * `./atproto-did.ts`.)
 *
 * Every local change is marked inline with `// CHANGED:`.
 *
 * In summary:
 *
 *   1. `DidError` ⇒ `AtprotoIdentityError`. The fetch/zod error
 *      re-wrapping in `DidResolverBase.resolve` is not included:
 *      `fetchJson` already throws this package's typed errors.
 *   2. The `@atproto-labs/fetch` pipe (`fetchOkProcessor`,
 *      `fetchJsonProcessor`, `fetchJsonZodProcessor(didDocumentValidator)`)
 *      ⇒ `fetchJson` from `../xrpc.ts` with the hand-written
 *      `isDidDocument` guard. The response content-type is not checked;
 *      the `Accept` header is kept as upstream; `fetchJson` owns the
 *      redirect policy.
 *   3. `assertDidPlc` ⇒ an `isDidPlc` check (the assertion variant is not
 *      vendored in `./atproto-did.ts`).
 *   4. `@atproto/did`'s zod-inferred `DidDocument` ⇒ the subset this
 *      package reads (`id`, `alsoKnownAs`, `service`); the generic
 *      `DidMethods<M>` map ⇒ fixed `plc` / `web` entries, dispatched with
 *      `isDidPlc` / `isDidWeb` instead of `extractDidMethod`.
 *   5. `ResolveDidOptions.noCache` is not included (no cache layer here).
 *   6. Types are inlined from the upstream `.d.ts` files.
 */

// CHANGED: upstream imports, kept for reference.
// import { DidError, assertDidPlc, didDocumentValidator, didWebToUrl } from "@atproto/did";
// import { bindFetch, fetchJsonProcessor, fetchJsonZodProcessor, fetchOkProcessor } from "@atproto-labs/fetch";
// import { pipe } from "@atproto-labs/pipe";
// CHANGED: the error class is `AtProtoIdentityError` in this package; aliased
// here so the vendored body stays byte-close to upstream.
import { AtProtoIdentityError as AtprotoIdentityError } from "../errors.ts";
import { fetchJson } from "../xrpc.ts";
import {
  buildDidWebDocumentUrl,
  isDidPlc,
  isDidWeb,
  type DidPlc,
  type DidWeb,
} from "./atproto-did.ts";

// ------------------------------------------------------------ did-method.ts

// CHANGED: `noCache` dropped.
// export type ResolveDidOptions = {
//   signal?: AbortSignal;
//   noCache?: boolean;
// };
export type ResolveDidOptions = {
  signal?: AbortSignal;
};

// CHANGED: `Did<Method>` / `DidDocument | PromiseLike<DidDocument>` ⇒ the
// DID string type and a plain `Promise`.
// export interface DidMethod<Method extends string> {
//   resolve: (did: Did<Method>, options?: ResolveDidOptions) => DidDocument | PromiseLike<DidDocument>;
// }
export interface DidMethod<Did extends string> {
  resolve(did: Did, options?: ResolveDidOptions): Promise<DidDocument>;
}

// CHANGED: `DidDocument` is the subset of `@atproto/did`'s zod
// `didDocumentSchema` that this package reads, narrowed by hand.
// Other services may use any `type` and `serviceEndpoint` shape DID Core
// allows; only `#atproto_pds` has to be a plain string, and
// `isAtprotoPersonalDataServerService` checks that one.
export interface DidService {
  id?: string;
  type?: string | string[];
  serviceEndpoint?: string | object;
}

export interface DidDocument {
  id?: string;
  alsoKnownAs?: string[];
  service?: DidService[];
}

/** A `DidDocument` whose `id` has been checked against the requested DID. */
export type ResolvedDocument = DidDocument & { id: string };

const isDidService = (value: unknown): value is DidService =>
  typeof value === "object" &&
  value !== null &&
  (!("id" in value) || typeof value.id === "string") &&
  (!("type" in value) ||
    typeof value.type === "string" ||
    (Array.isArray(value.type) &&
      value.type.every((type): type is string => typeof type === "string"))) &&
  (!("serviceEndpoint" in value) ||
    typeof value.serviceEndpoint === "string" ||
    (typeof value.serviceEndpoint === "object" &&
      value.serviceEndpoint !== null));

const isDidDocument = (value: unknown): value is DidDocument =>
  typeof value === "object" &&
  value !== null &&
  (!("id" in value) || typeof value.id === "string") &&
  (!("alsoKnownAs" in value) ||
    (Array.isArray(value.alsoKnownAs) &&
      value.alsoKnownAs.every(
        (alias): alias is string => typeof alias === "string",
      ))) &&
  (!("service" in value) ||
    (Array.isArray(value.service) && value.service.every(isDidService)));

// CHANGED: stands in for upstream's `fetchSuccessHandler` pipe (shared by
// methods/plc.ts and methods/web.ts) plus the request options each
// method passes to `this.fetch`.
// const fetchSuccessHandler = pipe(
//   fetchOkProcessor(),
//   fetchJsonProcessor(/^application\/(did\+ld\+)?json$/),
//   fetchJsonZodProcessor(didDocumentValidator),
// );
// CHANGED: `redirect: "error"` dropped; `fetchJson` refuses redirects itself.
const DID_DOCUMENT_REQUEST = {
  headers: { accept: "application/did+ld+json,application/json" },
} satisfies Pick<RequestInit, "headers">;

// ----------------------------------------------------------- methods/plc.ts

export type DidPlcMethodOptions = {
  /**
   * @default globalThis.fetch
   */
  // CHANGED: `Fetch` from `@atproto-labs/fetch` ⇒ `typeof globalThis.fetch`.
  // fetch?: Fetch;
  fetch?: typeof globalThis.fetch;
  /**
   * @default 'https://plc.directory/'
   */
  plcDirectoryUrl?: string | URL;
};

export class DidPlcMethod implements DidMethod<DidPlc> {
  // protected readonly fetch: Fetch<unknown>;
  protected readonly fetch: typeof globalThis.fetch;
  readonly plcDirectoryUrl: URL;

  constructor(options?: DidPlcMethodOptions) {
    this.plcDirectoryUrl = new URL(
      options?.plcDirectoryUrl || "https://plc.directory/",
    );
    // CHANGED: `bindFetch` ⇒ plain default; `fetchJson` calls it as a free
    // function, so no binding is needed.
    // this.fetch = bindFetch(options?.fetch);
    this.fetch = options?.fetch ?? globalThis.fetch;
  }

  async resolve(
    did: DidPlc,
    options?: ResolveDidOptions,
  ): Promise<DidDocument> {
    // Although the did should start with `did:plc:` (thanks to typings), we
    // should still check if the msid is valid.
    // CHANGED: `assertDidPlc(did)` ⇒ guard + `AtprotoIdentityError`.
    // assertDidPlc(did);
    if (!isDidPlc(did)) {
      throw new AtprotoIdentityError({ message: `Not a did:plc: ${did}` });
    }

    // Should never throw
    // CHANGED: a root-relative path would drop any base path on a custom
    // directory URL (`https://host/plc/`), so the DID is appended to the
    // directory path instead.
    // const url = new URL(`/${encodeURIComponent(did)}`, this.plcDirectoryUrl);
    const url = new URL(
      encodeURIComponent(did),
      this.plcDirectoryUrl.href.replace(/\/?$/, "/"),
    );

    // CHANGED: `this.fetch(...).then(fetchSuccessHandler)` ⇒ `fetchJson`.
    // return this.fetch(url, {
    //   redirect: "error",
    //   headers: { accept: "application/did+ld+json,application/json" },
    //   signal: options?.signal,
    // }).then(fetchSuccessHandler);
    return fetchJson({
      fetchImpl: this.fetch,
      url,
      signal: options?.signal,
      isResponse: isDidDocument,
      init: DID_DOCUMENT_REQUEST,
    });
  }
}

// ----------------------------------------------------------- methods/web.ts

export type DidWebMethodOptions = {
  // CHANGED: `Fetch` from `@atproto-labs/fetch` ⇒ `typeof globalThis.fetch`.
  // fetch?: Fetch;
  fetch?: typeof globalThis.fetch;
  /** @default true */
  allowHttp?: boolean;
};

export class DidWebMethod implements DidMethod<DidWeb> {
  // protected readonly fetch: Fetch<unknown>;
  protected readonly fetch: typeof globalThis.fetch;
  protected readonly allowHttp: boolean;

  constructor({
    fetch = globalThis.fetch,
    allowHttp = true,
  }: DidWebMethodOptions = {}) {
    // CHANGED: `bindFetch(fetch)` ⇒ stored as-is (see `DidPlcMethod`).
    // this.fetch = bindFetch(fetch);
    this.fetch = fetch;
    this.allowHttp = allowHttp;
  }

  async resolve(
    did: DidWeb,
    options?: ResolveDidOptions,
  ): Promise<DidDocument> {
    const didDocumentUrl = buildDidWebDocumentUrl(did);

    if (!this.allowHttp && didDocumentUrl.protocol === "http:") {
      // CHANGED: `DidError` ⇒ `AtprotoIdentityError`.
      // throw new DidError(
      //   did,
      //   'Resolution of "http" did:web is not allowed',
      //   "did-web-http-not-allowed",
      // );
      throw new AtprotoIdentityError({
        message: `Resolution of "http" did:web is not allowed: ${did}`,
      });
    }

    // Note we do not explicitly check for "localhost" here. Instead, we rely on
    // the injected 'fetch' function to handle the URL. If the URL is
    // "localhost", or resolves to a private IP address, the fetch function is
    // responsible for handling it.
    // CHANGED: `this.fetch(...).then(fetchSuccessHandler)` ⇒ `fetchJson`.
    // return this.fetch(didDocumentUrl, {
    //   redirect: "error",
    //   headers: { accept: "application/did+ld+json,application/json" },
    //   signal: options?.signal,
    // }).then(fetchSuccessHandler);
    return fetchJson({
      fetchImpl: this.fetch,
      url: didDocumentUrl,
      signal: options?.signal,
      isResponse: isDidDocument,
      init: DID_DOCUMENT_REQUEST,
    });
  }
}

// ------------------------------------------------------ did-resolver-base.ts

// CHANGED: `DidMethods<M extends string>` ⇒ the two ATProto methods.
// export type DidMethods<M extends string> = {
//   [K in M]: DidMethod<K>;
// };
export type DidMethods = {
  plc: DidMethod<DidPlc>;
  web: DidMethod<DidWeb>;
};

// export class DidResolverBase<M extends string = string> implements DidResolver<M> {
export class DidResolverBase {
  // CHANGED: the `Map` built from `Object.entries` ⇒ the typed pair, so
  // dispatch below needs no `extractDidMethod`.
  // protected readonly methods: Map<string, DidMethod<M>>;
  protected readonly methods: DidMethods;

  constructor(methods: DidMethods) {
    // this.methods = new Map(Object.entries(methods));
    this.methods = methods;
  }

  async resolve(
    did: string,
    options?: ResolveDidOptions,
  ): Promise<ResolvedDocument> {
    options?.signal?.throwIfAborted();

    // CHANGED: method lookup by prefix guard instead of `extractDidMethod`.
    // const method = extractDidMethod(did);
    // const resolver = this.methods.get(method);
    const resolver: DidMethod<string> | undefined = isDidPlc(did)
      ? this.methods.plc
      : isDidWeb(did)
        ? this.methods.web
        : undefined;
    if (!resolver) {
      // CHANGED: `DidError` ⇒ `AtprotoIdentityError`.
      // throw new DidError(did, `Unsupported DID method`, "did-method-invalid", 400);
      throw new AtprotoIdentityError({
        message: `Unsupported DID method: ${did}`,
      });
    }

    // CHANGED: the `try`/`catch` that re-wraps `FetchResponseError`,
    // `FetchError`, and `ZodError` into `DidError` is not included;
    // `fetchJson` already throws `AtprotoHttpError` / `AtprotoError`.
    // try {
    //   const document = await resolver.resolve(did, options);
    //   if (document.id !== did) {
    //     throw new DidError(
    //       did,
    //       `DID document id (${document.id}) does not match DID`,
    //       "did-document-id-mismatch",
    //       400,
    //     );
    //   }
    //   return document;
    // } catch (err) {
    //   if (err instanceof FetchResponseError) {
    //     const status = err.response.status >= 500 ? 502 : err.response.status;
    //     throw new DidError(did, err.message, "did-fetch-error", status, err);
    //   }
    //   if (err instanceof FetchError) {
    //     throw new DidError(did, err.message, "did-fetch-error", 400, err);
    //   }
    //   if (err instanceof ZodError) {
    //     throw new DidError(did, err.message, "did-document-format-error", 503, err);
    //   }
    //   throw DidError.from(err, did);
    // }
    const document = await resolver.resolve(did, options);
    const { id } = document;
    if (id !== did) {
      throw new AtprotoIdentityError({
        message: `DID document id (${id ?? "(no id)"}) does not match DID: ${did}`,
      });
    }
    return { ...document, id };
  }
}
