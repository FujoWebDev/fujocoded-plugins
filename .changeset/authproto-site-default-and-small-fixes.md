---
"@fujocoded/authproto": minor
---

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
