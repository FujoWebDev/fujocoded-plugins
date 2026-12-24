import { afterEach, describe, expect, test, vi } from "vitest";

import type {
  AstroIntegrationLogger,
  AstroUserConfig,
  IntegrationResolvedRoute,
} from "astro";
import { validateConfig } from "astro/config";

import authproto from "../src/index.ts";

const DRIVER = { name: "astro:db" } as const;

/** Collects what Authproto says while Astro starts, as `level: message`. */
const createLogger = () => {
  const lines: string[] = [];
  const record = (level: string) => (message: string) => {
    lines.push(`${level}: ${message}`);
  };
  const logger: AstroIntegrationLogger = {
    options: { dest: { write: () => true }, level: "info" },
    label: "authproto",
    fork: () => logger,
    debug: record("debug"),
    info: record("info"),
    warn: record("warn"),
    error: record("error"),
  };
  return { lines, logger };
};

/**
 * Runs Authproto's checks on a site whose Astro config is `astroConfig`. The
 * default is a site where nothing needs fixing.
 */
const checkSite = async ({
  options = { applicationName: "Boba-tan's blog", driver: DRIVER },
  astroConfig = {
    security: { allowedDomains: [{ hostname: "bobatan.fujocoded.test" }] },
  },
}: {
  options?: Parameters<typeof authproto>[0];
  astroConfig?: AstroUserConfig;
}) => {
  const { lines, logger } = createLogger();
  const config = await validateConfig(
    {
      site: "https://bobatan.fujocoded.test/",
      adapter: { name: "@astrojs/node", hooks: {} },
      server: { host: true },
      ...astroConfig,
    },
    "/site/",
    "build",
  );
  await authproto(options).hooks["astro:config:done"]?.({
    config,
    // Authproto's own routes are rendered on demand, so Astro always reports
    // a server build.
    buildOutput: "server",
    injectTypes: () => new URL("file:///site/.astro/types.d.ts"),
    setAdapter: () => {},
    logger,
  });
  return lines;
};

/** One route as Astro lists it, once it knows every route on the site. */
const route = ({
  origin,
  isPrerendered,
}: Pick<IntegrationResolvedRoute, "origin" | "isPrerendered">) => ({
  origin,
  isPrerendered,
  type: "page" as const,
  pattern: "/",
  patternRegex: /^\/$/,
  entrypoint: "src/pages/index.astro",
  params: [],
  segments: [],
  generate: () => "/",
});

/** Lists the site's routes to Authproto once per entry, as Astro does on each page save. */
const checkRoutes = async (...routeLists: IntegrationResolvedRoute[][]) => {
  const { lines, logger } = createLogger();
  // The warning is remembered for as long as the module is loaded, so each
  // list of routes starts from a fresh copy.
  vi.resetModules();
  const { default: freshAuthproto } = await import("../src/index.ts");
  const { hooks } = freshAuthproto({
    applicationName: "Boba-tan's blog",
    driver: DRIVER,
  });
  for (const routes of routeLists) {
    await hooks["astro:routes:resolved"]?.({ routes, logger });
  }
  return lines;
};

const PRERENDERED_PAGE = route({ origin: "project", isPrerendered: true });
const ON_DEMAND_PAGE = route({ origin: "project", isPrerendered: false });
const CONFIG_REDIRECT = {
  ...route({ origin: "project", isPrerendered: false }),
  type: "redirect" as const,
};
const AUTHPROTO_ROUTE = route({ origin: "external", isPrerendered: false });

describe("what Authproto says while Astro starts", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  test("a site that is set up says nothing, with Astro's default output", async () => {
    expect(await checkSite({})).toEqual([]);
  });

  test("a site with a page rendered on demand says nothing", async () => {
    expect(
      await checkRoutes([PRERENDERED_PAGE, ON_DEMAND_PAGE, AUTHPROTO_ROUTE]),
    ).toEqual([]);
  });

  test("a site where every page is prerendered is told how to change one", async () => {
    expect(await checkRoutes([PRERENDERED_PAGE, AUTHPROTO_ROUTE])).toEqual([
      "warn: Every page on your site is prerendered, so the pages themselves can't tell who's logged in (a `server:defer` component still can). Add `export const prerender = false` to the pages that need it, or set `output: \"server\"` in your Astro config.",
    ]);
  });

  test("a redirect in the Astro config doesn't count as a page rendered on demand", async () => {
    expect(
      await checkRoutes([PRERENDERED_PAGE, CONFIG_REDIRECT, AUTHPROTO_ROUTE]),
    ).toHaveLength(1);
  });

  test("saving a page while developing doesn't repeat the warning", async () => {
    const routes = [PRERENDERED_PAGE, AUTHPROTO_ROUTE];
    expect(await checkRoutes(routes, routes, routes)).toHaveLength(1);
  });

  test("a site with no pages of its own says nothing", async () => {
    expect(await checkRoutes([AUTHPROTO_ROUTE])).toEqual([]);
  });

  test("an empty `allowedDomains` suggests the site's own hostname, with Astro's default output", async () => {
    expect(await checkSite({ astroConfig: {} })).toEqual([
      'warn: security.allowedDomains is empty. Behind a TLS-terminating proxy, login POSTs can fail with "Cross-site form submissions are forbidden" because Astro can\'t trust X-Forwarded-Proto. Add to astro.config: security: { allowedDomains: [{ hostname: "bobatan.fujocoded.test", protocol: "https" }] }',
    ]);
  });

  test("an empty `allowedDomains` is fine when the origin check is off", async () => {
    expect(
      await checkSite({ astroConfig: { security: { checkOrigin: false } } }),
    ).toEqual([]);
  });

  test("development without a `driver` names Authproto's option", async () => {
    vi.stubEnv("NODE_ENV", "development");
    expect(
      await checkSite({ options: { applicationName: "Boba-tan's blog" } }),
    ).toEqual([
      "warn: Authproto's `driver` option isn't set, so logins are kept in memory and lost when the server restarts. That's ok while developing, but a production build will error until you choose one. To keep logins in memory there too, set `driver: { name: \"memory\" }`.",
    ]);
  });

  test("a production build without a `driver` explains what to set", async () => {
    await expect(
      checkSite({ options: { applicationName: "Boba-tan's blog" } }),
    ).rejects.toThrow(
      "Set Authproto's `driver` option before building for production: it's where logins are stored. If you're ok with logins being lost on every restart, say so with `driver: { name: \"memory\" }`. See https://docs.astro.build/en/reference/configuration-reference/#sessiondriver for the other choices.",
    );
  });
});
