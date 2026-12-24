import { OAuthSession } from "@atproto/oauth-client-node";
import { describe, expect, test } from "vitest";

import { getAuthproto } from "../src/helpers.ts";
import {
  TEST_ACCOUNT_DID,
  TEST_ACCOUNT_HANDLE,
  TEST_ACCOUNT_PDS,
} from "./support/auth-fixtures.ts";

const fetchHandler = async (input: string | URL | Request) =>
  new Response(input instanceof Request ? input.url : String(input));

const createContext = (locals: Partial<App.Locals>) => ({
  locals: {
    authproto: null,
    loggedInClient: null,
    loggedInUser: null,
    ...locals,
  },
});

describe("getAuthproto", () => {
  test("exposes logged-out server auth primitives", async () => {
    const auth = getAuthproto(createContext({}));

    expect(auth.user).toBeNull();
    expect(auth.account).toBeNull();
    expect(auth.oauthSession).toBeNull();
    expect(auth.pdsEndpoint).toBeNull();
    expect(() => auth.requireUser()).toThrow("requires a logged-in user");
    expect(() => auth.requireAccount()).toThrow("requires a logged-in account");
    expect(() => auth.requireOAuthSession()).toThrow(
      "requires a logged-in OAuth session",
    );
    await expect(auth.requirePdsEndpoint()).rejects.toThrow(
      "requires a logged-in OAuth session",
    );
  });

  test("exposes logged-in account primitives", async () => {
    const loggedInUser: NonNullable<App.Locals["loggedInUser"]> = {
      did: TEST_ACCOUNT_DID,
      handle: TEST_ACCOUNT_HANDLE,
      scopes: ["atproto", "transition:generic"],
      fetchHandler,
    };
    const loggedInClient: NonNullable<App.Locals["loggedInClient"]> =
      Object.create(OAuthSession.prototype);
    Object.defineProperties(loggedInClient, {
      did: { value: TEST_ACCOUNT_DID },
      fetchHandler: { value: fetchHandler },
      getTokenInfo: {
        value: async () => ({
          aud: TEST_ACCOUNT_PDS,
          iss: "https://auth.fujocoded.test",
          scope: "atproto transition:generic",
          sub: TEST_ACCOUNT_DID,
        }),
      },
      signOut: { value: async () => {} },
    });

    const auth = getAuthproto(
      createContext({
        loggedInClient,
        loggedInUser,
      }),
    );

    expect(auth.requireUser()).toEqual(loggedInUser);
    expect(auth.requireAccount()).toEqual({
      did: TEST_ACCOUNT_DID,
      handle: TEST_ACCOUNT_HANDLE,
      scopes: ["atproto", "transition:generic"],
      fetch: fetchHandler,
    });
    expect(auth.requireOAuthSession()).toBe(loggedInClient);
    await expect(auth.requirePdsEndpoint()).resolves.toBe(TEST_ACCOUNT_PDS);
    await expect(auth.pdsEndpoint).resolves.toBe(TEST_ACCOUNT_PDS);
  });
});
