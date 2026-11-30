---
"@fujocoded/atproto-smol": patch
---

- **`createClient().resolve()`** looks up a handle or DID and returns the
  account’s DID and PDS URL, plus its handle when verified.
- **`isRetryableError()`** helps you decide whether to retry a failed lookup.
- **`AtUri` and syntax helpers** parse AT URIs and check handles, supported
  DIDs, collection names, and record keys.
