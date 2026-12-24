import type {
  AstroIntegration,
  HookParameters,
  InjectedRoute,
  ViteUserConfig,
} from "astro";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import {
  getConfig,
  getHooksImport,
  getStoresImport,
  resolveDomains,
  type ConfigOptions,
} from "./lib/config.js";
import { readFile } from "node:fs/promises";

export type { OAuthScope } from "./lib/config.js";
export type { ResolveScopesHook, ResolveScopesInput } from "./lib/scopes.js";
export {
  account,
  blob,
  identity,
  include,
  permissionScopes,
  repo,
  rpc,
} from "./lib/permissions.js";

/**
 * Returns whether `git check-ignore` thinks the given absolute path is covered
 * by the project's gitignore rules. Returns `null` when git can't answer (no
 * git binary, not a git repo, etc.) so callers can fall back to a generic
 * message instead of pretending they know.
 */
const checkPathGitignored = (
  absolutePath: string,
  cwd: string,
): boolean | null => {
  try {
    execFileSync("git", ["check-ignore", "-q", "--", absolutePath], {
      cwd,
      stdio: "ignore",
    });
    return true;
  } catch (e: unknown) {
    if (
      typeof e === "object" &&
      e !== null &&
      "status" in e &&
      (e as { status?: number }).status === 1
    ) {
      return false;
    }
    return null;
  }
};

type VitePlugin = NonNullable<ViteUserConfig["plugins"]>[number];

const createServerVirtualModulesPlugin = (
  modules: Record<string, string>,
): VitePlugin => ({
  name: "vite-plugin-authproto-config",
  resolveId(id) {
    if (id in modules) {
      return `\0${id}`;
    }
  },
  load(id, options) {
    if (!id.startsWith("\0") || !options?.ssr) {
      return;
    }
    return modules[id.slice(1)];
  },
});

export const LOGGED_IN_DID_TEMPLATE = "{loggedInUser.did}";
export const LOGGED_IN_HANDLE_TEMPLATE = "{loggedInUser.handle}";
export const REDIRECT_TO_REFERER_TEMPLATE = "{referer}";

/**
 * Warns when none of the site's own pages can read the login.
 */
const warnIfAllPrerendered = (() => {
  // Astro lists the routes again on every page save while developing. Once
  // is enough, so we save whether we already gave the warning.
  let hasWarned = false;
  return ({
    routes,
    logger,
  }: Pick<HookParameters<"astro:routes:resolved">, "routes" | "logger">) => {
    // Authproto's own routes are always rendered on demand, so only the
    // site's own pages and endpoints say whether one can read the login.
    const siteRoutes = routes.filter(
      (route) => route.origin === "project" && route.type !== "redirect",
    );
    if (
      siteRoutes.length > 0 &&
      siteRoutes.every((route) => route.isPrerendered) &&
      !hasWarned
    ) {
      hasWarned = true;
      logger.warn(
        "Every page on your site is prerendered, so the pages themselves can't tell who's logged in (a `server:defer` component still can). Add `export const prerender = false` to the pages that need it, or set `output: \"server\"` in your Astro config.",
      );
    }
  };
})();

/**
 * Adds all the routes necessary for OAuth and its callbacks to work:
 * - `/oauth/login`, called to start the login flow
 * - `/oauth/callback`, called after the user has authorized the application
 * - `/oauth/logout`, called when the user wishes to log out
 */
const addOAuthRoutes = (injectRoute: (_: InjectedRoute) => void) => {
  injectRoute({
    pattern: "/oauth/login",
    entrypoint: path.join(import.meta.dirname, "./routes/oauth/login.js"),
    prerender: false,
  });
  injectRoute({
    pattern: "/oauth/callback",
    entrypoint: path.join(import.meta.dirname, "./routes/oauth/callback.js"),
    prerender: false,
  });
  injectRoute({
    pattern: "/oauth/logout",
    entrypoint: path.join(import.meta.dirname, "./routes/oauth/logout.js"),
    prerender: false,
  });
};

/**
 * Add two routes ATProto OAuth clients must have:
 * - `/client-metadata.json`, information about the client's identity and
 *   requested access
 * - `/jwks.json`, information about the cryptographic keys used in the
 *   authorization request
 */
const addAtProtoRoutes = (injectRoute: (_: InjectedRoute) => void) => {
  injectRoute({
    pattern: "/oauth-client-metadata.json",
    entrypoint: path.join(
      import.meta.dirname,
      "./routes/oauth-client-metadata.json.js",
    ),
    prerender: false,
  });
  injectRoute({
    pattern: "/jwks.json",
    entrypoint: path.join(import.meta.dirname, "./routes/jwks.json.js"),
    prerender: false,
  });
};

export default (
  configOptions: ConfigOptions = {
    applicationName: "AuthProto Application",
  },
): AstroIntegration => ({
  name: "fujocoded:authproto",
  hooks: {
    "astro:config:setup": (setupParams) => {
      const { injectRoute, addMiddleware, config } = setupParams;

      addOAuthRoutes(injectRoute);
      addAtProtoRoutes(injectRoute);

      // Make configuration values available throughout the application
      setupParams.updateConfig({
        vite: {
          plugins: [
            createServerVirtualModulesPlugin({
              "fujocoded:authproto/config": getConfig({
                options: configOptions,
                isDev: process.env.NODE_ENV === "development",
                devPort: config.server?.port,
                devServerHost: config.server?.host,
                site: config.site,
              }),
              "fujocoded:authproto/stores": getStoresImport(
                configOptions.driver?.name,
              ),
              "fujocoded:authproto/hooks": getHooksImport(
                configOptions.resolveScopesEntrypoint,
              ),
            }),
          ],
        },
      });

      addMiddleware({
        order: "pre",
        entrypoint: path.join(
          import.meta.dirname,
          "./routes/loopback-middleware.js",
        ),
      });

      // Add request interception that deals with authorizing the users during
      // the regular requests
      addMiddleware({
        order: "pre",
        entrypoint: path.join(import.meta.dirname, "./routes/middleware.js"),
      });
    },
    "astro:routes:resolved": ({ routes, logger }) => {
      warnIfAllPrerendered({ routes, logger });
    },
    "astro:config:done": async ({
      injectTypes,
      config,
      logger,
      buildOutput,
    }) => {
      if (!config.session?.driver && !config.adapter) {
        logger.error(
          "The ATproto OAuth integration uses Astro's session storage, which requires a session driver or an adapter. You have neither set. For more information, see https://docs.astro.build/en/guides/sessions/",
        );
      }
      if (!configOptions.driver) {
        if (process.env.NODE_ENV === "development") {
          logger.warn(
            "Authproto's `driver` option isn't set, so logins are kept in memory and lost when the server restarts. That's ok while developing, but a production build will error until you choose one. To keep logins in memory there too, set `driver: { name: \"memory\" }`.",
          );
        } else {
          throw new Error(
            "Set Authproto's `driver` option before building for production: it's where logins are stored. If you're ok with logins being lost on every restart, say so with `driver: { name: \"memory\" }`. See https://docs.astro.build/en/reference/configuration-reference/#sessiondriver for the other choices.",
          );
        }
      }
      if (!config.server.host && process.env.NODE_ENV === "development") {
        logger.error(
          "ATproto requires the local redirect URL to be 127.0.0.1 (not localhost) but your site is not running on a network address. Run `astro dev --host` to fix this.",
        );
      }
      if (
        // Astro's `output` setting can't answer this: a "static" site still
        // renders some routes on demand, and those are the ones that check
        // where a form was sent from.
        buildOutput === "server" &&
        config.security?.checkOrigin !== false &&
        (config.security?.allowedDomains?.length ?? 0) === 0
      ) {
        let publicHostname: string | undefined;
        let publicProtocol: string | undefined;
        try {
          const parsed = new URL(
            resolveDomains({
              options: configOptions,
              site: config.site,
              devUrl: undefined,
            }).applicationDomain,
          );
          if (
            parsed.protocol === "https:" &&
            parsed.hostname !== "localhost" &&
            parsed.hostname !== "127.0.0.1"
          ) {
            publicHostname = parsed.hostname;
            publicProtocol = "https";
          }
        } catch {
          // Non-URL applicationDomain values cannot produce a targeted hint.
        }
        const suggestion = publicHostname
          ? `Add to astro.config: security: { allowedDomains: [{ hostname: "${publicHostname}", protocol: "${publicProtocol}" }] }`
          : `Add your public hostname to security.allowedDomains in astro.config.`;
        logger.warn(
          `security.allowedDomains is empty. Behind a TLS-terminating proxy, login POSTs can fail with "Cross-site form submissions are forbidden" because Astro can't trust X-Forwarded-Proto. ${suggestion}`,
        );
      }
      if (
        configOptions.driver?.name === "fs" ||
        configOptions.driver?.name === "fs-lite"
      ) {
        const driverName = configOptions.driver.name;
        const driverBase = (
          configOptions.driver.options as { base?: string } | undefined
        )?.base;
        const projectRoot = fileURLToPath(config.root);

        if (driverBase) {
          const absoluteBase = path.isAbsolute(driverBase)
            ? driverBase
            : path.resolve(projectRoot, driverBase);
          const ignored = checkPathGitignored(absoluteBase, projectRoot);
          if (ignored === false) {
            logger.warn(
              `Authproto's "${driverName}" driver writes session data to "${driverBase}", which is NOT covered by your .gitignore. Add it before committing or you'll leak credentials. Also make sure only the server can read it on the host.`,
            );
          } else if (ignored === null) {
            logger.warn(
              `Authproto's "${driverName}" driver writes session data to "${driverBase}". Couldn't verify gitignore status (no git, or not a git repo). Make sure that location is gitignored and only the server can read it.`,
            );
          }
          // ignored === true: silent. The path is gitignored, nothing to flag.
        } else {
          logger.warn(
            `Authproto's "${driverName}" driver writes session data to disk. Set "options.base" to a path you control, add it to .gitignore, and make sure only the server can read it.`,
          );
        }
      }
      injectTypes({
        filename: "types.d.ts",
        content: await readFile(
          path.join(import.meta.dirname, "./types.d.ts"),
          {
            encoding: "utf-8",
          },
        ),
      });
      // Ship the virtual module declarations (config/hooks/stores) so apps that
      // import from `fujocoded:authproto/config` typecheck. Without this, the
      // declarations only exist inside the package's own source.
      injectTypes({
        filename: "virtual-modules.d.ts",
        content: await readFile(
          path.join(import.meta.dirname, "./virtual-modules.d.ts"),
          {
            encoding: "utf-8",
          },
        ),
      });
    },
    "astro:db:setup": ({ extendDb }) => {
      if (configOptions.driver?.name == "astro:db") {
        extendDb({
          configEntrypoint: path.join(import.meta.dirname, "./db/tables.js"),
        });
      }
    },
  },
});
