---
"@fujocoded/msw-atproto": patch
---

**`identity.resolveHandle(serviceUrl)`** creates an MSW handler for the mock
account’s handle. Register it with `server.use()` to serve handle lookups at the
XRPC service your client uses.
