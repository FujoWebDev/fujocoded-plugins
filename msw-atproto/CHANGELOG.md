# @fujocoded/msw-atproto

## 0.0.2

### Patch Changes

- [#59](https://github.com/FujoWebDev/fujocoded-plugins/pull/59) [`fe3114d`](https://github.com/FujoWebDev/fujocoded-plugins/commit/fe3114d4bbaa826fb9d6fbb33b02a9134a6f3d18) Thanks [@essential-randomness](https://github.com/essential-randomness)!

  **`identity.resolveHandle(serviceUrl)`** creates an MSW handler for the mock
  account’s handle. Register it with `server.use()` to serve handle lookups at the
  XRPC service your client uses.

- [#59](https://github.com/FujoWebDev/fujocoded-plugins/pull/59) [`fe3114d`](https://github.com/FujoWebDev/fujocoded-plugins/commit/fe3114d4bbaa826fb9d6fbb33b02a9134a6f3d18) Thanks [@essential-randomness](https://github.com/essential-randomness)!

  `vitest` is now an optional peer dependency, so installing
  `@fujocoded/msw-atproto` in a project that tests with `node:test` (or anything
  else) no longer pulls vitest in.

## 0.0.1

First release, yay!

As said in the README: `@fujocoded/msw-atproto` uses the power of
[MSW](https://mswjs.io/) to give you(r tests) fake, <u>stateful</u> ATproto
accounts that respond to HTTP requests exactly like real PDSes on the real
network would!
