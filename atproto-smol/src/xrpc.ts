import { AtProtoError, AtProtoHttpError } from "./errors.ts";

export type ResponseGuard<Value> = (value: unknown) => value is Value;

/**
 * The body an XRPC service sends with a non-2xx response. Both fields are
 * optional, as in `@atproto/xrpc`, so a body with only a `message` still
 * gets its message into the error.
 */
export type XrpcError = {
  error?: string;
  message?: string;
};

export const isXrpcError = (value: unknown): value is XrpcError =>
  typeof value === "object" &&
  value !== null &&
  (!("error" in value) || typeof value.error === "string") &&
  (!("message" in value) || typeof value.message === "string");

export function parseServiceUrl({
  value,
  label,
}: {
  value: string | URL;
  label: string;
}): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch (cause) {
    throw new AtProtoError({
      message: `Expected ${label} to be a URL, got ${String(value)}`,
      cause,
    });
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new AtProtoError({
      message: `Expected ${label} to be an http(s) URL, got ${String(value)}`,
    });
  }
  return url;
}

export function xrpcUrl({
  service,
  method,
  params = {},
}: {
  service: URL;
  method: string;
  params?: Record<string, string | number | boolean | undefined>;
}): URL {
  const url = new URL(service);
  url.pathname = url.pathname.replace(/\/$/, "") + `/xrpc/${method}`;
  url.search = "";
  url.hash = "";
  for (const [name, value] of Object.entries(params)) {
    if (value === undefined) {
      continue;
    }
    url.searchParams.set(name, String(value));
  }
  return url;
}

// Browsers hand back an opaque redirect with status 0; Node hands back
// the real 3xx.
export const isRedirect = (response: Response): boolean =>
  response.type === "opaqueredirect" ||
  (response.status >= 300 && response.status < 400);

/** The error for a non-2xx response, named from its XRPC body when it has one. */
async function httpError({
  response,
  url,
  signal,
}: {
  response: Response;
  url: URL;
  signal?: AbortSignal;
}): Promise<AtProtoHttpError> {
  // An error body that is not JSON (a proxy's HTML page) is not itself
  // an error worth reporting; the status is.
  const body: unknown = await response.json().catch(() => {
    // A caller giving up mid-body is their abort, not a bad body.
    signal?.throwIfAborted();
    // Not JSON; the status code is all there is to report.
    return undefined;
  });
  const errorBody = isXrpcError(body) ? body : undefined;
  const xrpcError = errorBody?.error;
  const detail = errorBody?.message ? `: ${errorBody.message}` : "";
  return new AtProtoHttpError({
    message: `${url.pathname} failed (${response.status}${
      xrpcError ? ` ${xrpcError}` : ""
    })${detail}`,
    status: response.status,
    xrpcError,
  });
}

export async function fetchJson<Value>({
  fetchImpl,
  url,
  signal,
  isResponse,
  init,
}: {
  fetchImpl: typeof globalThis.fetch;
  url: URL;
  signal?: AbortSignal;
  isResponse: ResponseGuard<Value>;
  /** Extra request headers for this call. */
  init?: Pick<RequestInit, "headers">;
}): Promise<Value> {
  // Manual mode lets us refuse a redirect and report it separately from a network failure.
  const response = await fetchImpl(url, {
    ...init,
    redirect: "manual",
    signal,
  });

  if (isRedirect(response)) {
    throw new AtProtoHttpError({
      message: `${url.pathname} redirected and redirects are refused`,
      status: response.status,
    });
  }

  if (!response.ok) {
    throw await httpError({ response, url, signal });
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch (cause) {
    // A caller giving up mid-body is their abort, not a bad body.
    signal?.throwIfAborted();
    throw new AtProtoError({
      message: `${url.pathname} returned a body that is not JSON`,
      cause,
    });
  }
  if (!isResponse(body)) {
    throw new AtProtoError({
      message: `${url.pathname} returned JSON with an unexpected shape`,
    });
  }
  return body;
}
