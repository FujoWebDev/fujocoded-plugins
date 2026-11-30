# `@fujocoded/atproto-smol`

A smol, zero-dependency library for ATProto identity resolution and syntax
checks. Works anywhere `fetch` exists—whether it's your server, someone's
browser, or a secret third thing.

## What is `@fujocoded/atproto-smol`?

`@fujocoded/atproto-smol` takes a handle (like `fujocoded.bsky.social`) or a DID
(the permanent ID behind an account) and finds the PDS (Personal Data Server)
that holds that account's data. From there, it provides the tools needed for
common ATproto operations. It's kept "smol" (😏) on purpose, with zero runtime
dependencies, so you can drop it into a browser bundle or a small package
without dragging in a full SDK.

Core tools like handle resolution, DID document loading, and `AtUri` parsing are
vendored from
[bluesky-social/atproto](https://github.com/bluesky-social/atproto) (MIT) and
trimmed down to the essentials.

## What's included in `@fujocoded/atproto-smol`?

In this package, you'll find:

- `createClient()`: Creates a client with `resolve({ repo, signal? })` that
  turns a handle or DID into `{ did, pds, handle }`, cached per client with
  bidirectional handle verification
- `AtProtoError` subclasses and `isRetryableError()`: Typed error classes for
  `instanceof` checks and deciding when a failure is worth retrying
- `AtUri`: The AT URI parser from `@atproto/syntax`
- `isValidHandle()` and `isAtprotoDid()`: Check whether a value is a valid
  handle or supported DID (`did:plc` or `did:web`) before calling `resolve()`
- `isAtUriString()`, `assertAtUriString()`, `ensureValidNsid()`, and
  `ensureValidRecordKey()`: Validate an AT URI (`at://...`), collection name, or
  record key before you use it

## What can you do with `@fujocoded/atproto-smol`?

- **Find where a Bluesky user's data lives** so your app can fetch their public
  posts or profile straight from their PDS, with no API key required
- **Check that a custom domain handle really belongs to an account** before
  showing it on a profile card or guestbook entry (the handle and DID must point
  at each other)
- **Parse and validate ATProto links and form inputs** in a browser bundle or
  edge worker without pulling in a full SDK

## Setup

1. Run the following command:

   ```bash
   npm add @fujocoded/atproto-smol
   ```

2. Resolve a handle or DID:

   ```ts
   import { createClient } from "@fujocoded/atproto-smol";

   const client = createClient();
   const { did, pds, handle } = await client.resolve({
     repo: "fujocoded.bsky.social",
   });
   ```

> [!NOTE]
>
> **Looking up a `did:web` in a browser requires CORS.** The default Bluesky
> resolver turns a handle into a DID. If it returns a `did:web`, the client
> still fetches the DID document from the account’s domain. In practice this
> means that if the domain doesn’t allow cross-origin requests, you’ll need to
> resolve that DID on your server and return the result to your browser. A
> handle-to-DID response alone doesn’t tell you the PDS. A `did:plc` uses the
> PLC directory.

> [!IMPORTANT]
>
> Fetching an account's `pds` from your server can send a request to a private
> network address chosen by the account owner. Only fetch it if your server
> trusts that destination.

## Okay how do I _actually_ do stuff with this?

### Fetch an account’s Bluesky profile

Use the `did` and `pds` from Setup to read the account’s public profile:

```ts
const url = new URL("/xrpc/com.atproto.repo.getRecord", pds);
url.search = new URLSearchParams({
  repo: did,
  collection: "app.bsky.actor.profile",
  rkey: "self",
}).toString();

const response = await fetch(url, { redirect: "error" });
if (!response.ok) {
  throw new Error(`Profile lookup failed (HTTP ${response.status})`);
}
const { value: profile } = await response.json();
```

### Find an account by DID

```ts
const { pds, handle } = await client.resolve({
  repo: "did:plc:737bslnnf7vyaktosjlrshmd",
});
```

If the handle claim can’t be verified, `handle` is `undefined`. Try either
lookup with the [live example](./__examples__/resolve.mjs).

### Handle a failed lookup

```ts
import { AtProtoHandleNotFoundError } from "@fujocoded/atproto-smol";

try {
  await client.resolve({ repo: "bobatan.fujocoded.com" });
} catch (error) {
  if (!(error instanceof AtProtoHandleNotFoundError)) throw error;
  console.log(`No account found for ${error.handle}`);
}
```

The [offline example](./__examples__/offline/) also covers an invalid handle and
a temporary directory outage.

### Read a record link

Use the vendored syntax helpers to check an AT URI and read its parts locally:

```ts
import { AtUri, isAtUriString } from "@fujocoded/atproto-smol";

const link = "at://bobatan.fujocoded.com/app.bsky.actor.profile/self";
if (isAtUriString(link)) {
  const uri = new AtUri(link);
  console.log(uri.collection, uri.rkey); // app.bsky.actor.profile self
}
```

## Configuring the client

`createClient()` works with no arguments. Pass an options object when you need a
custom `fetch`, different infrastructure, or a different cache TTL:

- `fetch`, optional. Custom `fetch` implementation for tests or custom
  transports. Defaults to `globalThis.fetch` (looked up per call, so test stubs
  like MSW still work)
- `handleResolver`, optional. XRPC service URL used to turn handles into DIDs.
  Defaults to Bluesky's public AppView (`https://public.api.bsky.app`). Pass
  `null` to resolve handles directly via DNS-over-HTTPS and
  `/.well-known/atproto-did` instead. An XRPC outage does not switch the client
  to DNS
- `dohEndpoint`, optional. DNS-over-HTTPS server (`application/dns-json`) used
  only with `handleResolver: null`. Defaults to Cloudflare
  (`https://cloudflare-dns.com/dns-query`)
- `plcDirectory`, optional. Directory URL for `did:plc` lookups. Defaults to
  `https://plc.directory`
- `identityTtlMs`, optional. How long to remember a resolved identity in
  milliseconds. Defaults to `3600000` (1 hour)

```ts
import { createClient } from "@fujocoded/atproto-smol";

const client = createClient({ handleResolver: null });

const { did, pds } = await client.resolve({ repo: "bobatan.fujocoded.com" });
```

## Caching and cancellation

Each client remembers resolved identities for `identityTtlMs` (1 hour by
default), and concurrent calls for the same handle or DID share one network
lookup. Failed lookups aren't cached, so the next call tries again.

Pass an `AbortSignal` to cancel a single lookup. To set a deadline, pass
`AbortSignal.timeout(5000)` for a five-second timeout.

```ts
import { createClient } from "@fujocoded/atproto-smol";

const client = createClient();
const controller = new AbortController();
const identity = await client.resolve({
  repo: "fujocoded.bsky.social",
  signal: controller.signal,
});
```

Aborting your `signal` only cancels your call. If another part of your app is
waiting on the same lookup, it still finishes unless every caller aborts.

## Error handling

If you cancel a lookup, `resolve()` rejects with your signal’s `reason`. Check
for cancellation before deciding whether to retry.

For other lookup failures, `isRetryableError(error)` returns `true` for handle
lookup transport failures, HTTP 429 or 5xx errors, and any `TypeError`
(including network failures from `fetch`).

Use `instanceof` when you need more detail:

- `AtProtoInvalidHandleError` means the handle is malformed.
  `AtProtoHandleNotFoundError` means it’s valid but didn’t resolve to a DID.
- `AtProtoHttpError` exposes the HTTP `status` and, when available, the
  `xrpcError` returned by the service.
- `AtProtoIdentityError` covers identity failures such as a mismatched DID or a
  missing PDS. When you start with a DID and only its handle claim can’t be
  verified, the lookup succeeds with `handle: undefined`.
- `AtProtoInvalidUriError` reports invalid AT URI syntax. `AtProtoError` is the
  base class for the package’s errors.
