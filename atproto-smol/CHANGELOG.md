# @fujocoded/atproto-smol

## 0.0.1

### Patch Changes

- [#59](https://github.com/FujoWebDev/fujocoded-plugins/pull/59) [`fe3114d`](https://github.com/FujoWebDev/fujocoded-plugins/commit/fe3114d4bbaa826fb9d6fbb33b02a9134a6f3d18) Thanks [@essential-randomness](https://github.com/essential-randomness)!

  - **`createClient().resolve()`** looks up a handle or DID and returns the
    account’s DID and PDS URL, plus its handle when verified.
  - **`isRetryableError()`** helps you decide whether to retry a failed lookup.
  - **`AtUri` and syntax helpers** parse AT URIs and check handles, supported
    DIDs, collection names, and record keys.
