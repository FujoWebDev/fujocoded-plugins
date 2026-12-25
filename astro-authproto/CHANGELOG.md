# @fujocoded/authproto

## 0.5.0

### Minor Changes

- [#63](https://github.com/FujoWebDev/fujocoded-plugins/pull/63) [`1b9bd33`](https://github.com/FujoWebDev/fujocoded-plugins/commit/1b9bd33915b7470bb268a11dce8aef61dcf38afc) Thanks [@essential-randomness](https://github.com/essential-randomness)!

  - `applicationDomain` is now optional and defaults to the `site` in your Astro
    config. When neither is set, development still works, but a production build
    will error.
  - Logging out when you're already logged out sends you back to the page you
    came from, instead of a 404 at `/oauth/{referer}`. If your
    `afterLogout` redirect uses `{loggedInUser.handle}` or `{loggedInUser.did}`,
    it will redirect to `/` instead since there's no login to fill them in.
  - `{referer}` inside a redirect's query string, as in `/welcome?next={referer}`,
    is encoded once instead of twice.
  - Being sent back to a page whose address has a second `?`, like
    `/search?q=what?now`, keeps the whole address instead of cutting it off at
    the second `?`.
  - A redirect that ends in a `#fragment`, like `/done?next={referer}#receipt`,
    keeps the fragment at the end of the address instead of folding it into the
    query.
  - Screen readers announce the default login field as "ATProto handle or DID".
  - `getAuthproto(Astro)` from `@fujocoded/authproto/helpers` gives server code
    the logged-in user, their account details, their OAuth session, and their
    PDS URL.
  - The startup warning about `output: "static"` no longer shows on every site
    that uses Astro's default output. It now only shows when every page on your
    site is prerendered, and tells you how to change that.
  - The `security.allowedDomains` hint also shows on sites that use Astro's
    default output, where it was skipped before.
  - The messages about a missing `driver` now say it's Authproto's `driver`
    option, and how to keep logins in memory on purpose:
    `driver: { name: "memory" }`.

## 0.4.1

### Patch Changes

- [`56d8883`](https://github.com/FujoWebDev/fujocoded-plugins/commit/56d88835853a6f5cca191ba9fed5352f81f4361a) Thanks [@essential-randomness](https://github.com/essential-randomness)!

  Support Astro 7!
  - The `astro` peer dependency now accepts `^7.0.0`, and `@astrojs/db` now
    accepts `^0.21.0`.
  - Drop the `drizzle-orm` peer dependency. `@astrojs/db` brings its own.
  - Remove the deprecated `astro-integration-kit` dependency.

## 0.4.0

### Minor Changes

- [#46](https://github.com/FujoWebDev/fujocoded-plugins/pull/46) [`4c266d6`](https://github.com/FujoWebDev/fujocoded-plugins/commit/4c266d66fbe990c6ccbec9a0aeaec67fe92ed375) Thanks [@essential-randomness](https://github.com/essential-randomness)!

  Add scoped login controls, an Authorize component for requesting extra
  permissions after login, and helpers for building ATProto permission scopes.

  ## Breaking changes
  - Login and logout now default to returning users to the referring page instead
    of `/`. Set `redirects.afterLogin` and `redirects.afterLogout` to `/` to keep
    the old behavior.
  - `<Login />` no longer defaults the input placeholder to `handle.bsky.social`;
    pass `placeholder="handle.bsky.social"` if you want that exact prompt.
  - `Astro.locals.loggedInUser` now includes a required `scopes` array. Update
    tests, mocks, and custom local assignments to include `scopes: []` when no
    grants are needed.

### Patch Changes

- [`b320880`](https://github.com/FujoWebDev/fujocoded-plugins/commit/b3208804aea71352851c4076cb7fa26933b4faa6) Thanks [@essential-randomness](https://github.com/essential-randomness)!

  bump @atproto/oauth-client @atproto/oauth-client-node et al.

## 0.3.1

### Patch Changes

- 7e3f1e7: Fix custom-redirect / referer parsing in the OAuth callback so encoded
  `redirect` and `referer` values are no longer silently dropped on login.
- 7e3f1e7: Fix custom-redirect / referer state parsing in the OAuth callback. The OAuth client wraps our state under an opaque key in the URL `state` param and returns the original value as `clientCallback.state`, so we now read from there instead of `requestUrl.searchParams.get("state")` — which was always the wrapped value and never parsed as JSON.

  Also improve `astro-authproto` README and `02-read-bsky-profile` example:
  - Document `session` driver setup and full integration config in install steps.
  - Clarify `applicationDomain` should be the full URL with scheme (e.g. `https://example.com`, or `http://127.0.0.1:4321` locally).
  - Add a "Shipping it" production section.
  - Update the read-profile example to use `getBlueskyAgent` from `@fujocoded/authproto/helpers` instead of constructing `AtpBaseClient` directly, and fix the avatar `alt` to use a JSX expression.

- 7e3f1e7: Use Astro's actual dev server port for the OAuth callback URL in development
  instead of always assuming `4321`. If you run `astro dev --port 4322` (or set
  `server.port` in your Astro config), Authproto now points OAuth at the right
  local URL.

## 0.3.0

### Minor Changes

- 4edfdd1: Support Astro 6.
- b728333: Add loggedInClient to Astro.locals and expose the full OAuthSession for the new lex package.

### Patch Changes

- 4edfdd1: Export client metadata domain from config so registered and runtime clients stay consistent.
- b728333: Add input attributes to Login component for better mobile UX (placeholder, inputmode, autocorrect, autocapitalize, autocomplete, spellcheck).
  Allow user to pass down form props to form.
  Partially based on https://tangled.org/strings/did:plc:4gt3dbmp4pydjiemob4konzm/3mihke6jals22

## 0.2.0

### Minor Changes

- 2e1dc6e: Use oauth-client-metadata in place of client-metadata for permission check

### Patch Changes

- 5afb389: Directly return error about missing username field
- 03e7133: Allow using AUTHPROTO_EXTERNAL_DOMAIN to override oauth redirect

## 0.1.4

### Patch Changes

- fc63bca: - Add error handling to OAuth login and callback flows.
  - Fix bug where successful logins incorrectly stored an "UNKNOWN" error code in the session.
  - Move asDrizzleTable conversion from tables.ts to db store where it's actually used.

## 0.1.3

### Patch Changes

- f52de84: Fix issues when not having astro:db installed
