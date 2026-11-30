import {
  createIdentityResolver,
  type AtProtoIdentity,
  type IdentityOptions,
  type ResolveRequest,
} from "./identity.ts";

export type CreateClientOptions = IdentityOptions & {
  /** Defaults to the global `fetch`. */
  fetch?: typeof globalThis.fetch;
};

export interface AtProtoClient {
  resolve: (request: ResolveRequest) => Promise<AtProtoIdentity>;
}

export function createClient(options: CreateClientOptions = {}): AtProtoClient {
  const { fetch, ...identityOptions } = options;
  // Looked up on each call, so a `fetch` patched after the client is made
  // (MSW, test stubs) is still used.
  const fetchImpl = fetch ?? ((input, init) => globalThis.fetch(input, init));

  const resolve = createIdentityResolver({
    ...identityOptions,
    fetch: fetchImpl,
  });

  return {
    resolve,
  };
}
