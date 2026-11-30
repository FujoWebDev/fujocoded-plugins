---
"@fujocoded/msw-atproto": patch
---

`vitest` is now an optional peer dependency, so installing
`@fujocoded/msw-atproto` in a project that tests with `node:test` (or anything
else) no longer pulls vitest in.
