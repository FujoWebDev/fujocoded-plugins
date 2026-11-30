# Offline identity lookup

Look up Boba-tan's account by handle and DID. This Node example uses
`@fujocoded/msw-atproto` for the fake account. The example mocks Cloudflare’s
DNS-over-HTTPS response with `http.get()` from MSW.

The script checks Boba-tan’s PDS and verified handle, then tries three failures:
an invalid handle, an unclaimed handle, and a PLC directory that returns
HTTP 503.

From the repository root:

```sh
pnpm i
pnpm --filter @fujocoded/msw-atproto --filter @fujocoded/atproto-smol build
node atproto-smol/__examples__/offline/resolve-identity.mjs
```
