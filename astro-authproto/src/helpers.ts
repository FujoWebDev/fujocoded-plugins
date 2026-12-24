import { AtpBaseClient } from "@atproto/api";
import { IdResolver } from "@atproto/identity";
import type { APIContext } from "astro";

export type AuthprotoServerContext = ReturnType<typeof getAuthproto>;
export type AuthprotoAccount = NonNullable<AuthprotoServerContext["account"]>;

const IDENTITY_RESOLVER = new IdResolver({});
export const getDid = async ({ didOrHandle }: { didOrHandle: string }) => {
  if (didOrHandle.startsWith("did:")) {
    return didOrHandle;
  }
  return await IDENTITY_RESOLVER.handle.resolve(didOrHandle);
};

const getPdsUrl = async ({ didOrHandle }: { didOrHandle: string }) => {
  const did = await getDid({ didOrHandle });
  if (!did) {
    throw new Error(`Did not resolve to a valid DID: ${didOrHandle}`);
  }
  const atprotoData = await IDENTITY_RESOLVER.did.resolveAtprotoData(did);
  return atprotoData.pds;
};

/**
 * Returns who is logged in for this request: the user, their account details,
 * their OAuth session, and their PDS URL.
 *
 * Everything is `null` when nobody is logged in. The `require*` helpers are for
 * code that only runs behind a login, and will error instead.
 */
export function getAuthproto(astro: Pick<APIContext, "locals">) {
  const user = astro.locals.loggedInUser;
  const oauthSession = astro.locals.loggedInClient;
  const account = user && {
    did: user.did,
    handle: user.handle,
    scopes: user.scopes,
    fetch: user.fetchHandler,
  };

  const requireOAuthSession = () => {
    if (!oauthSession) {
      throw new Error("Authproto requires a logged-in OAuth session.");
    }
    return oauthSession;
  };
  // An OAuth token's audience is the server it was issued for: the user's PDS.
  const requirePdsEndpoint = async () =>
    (await requireOAuthSession().getTokenInfo()).aud;

  return {
    user,
    account,
    oauthSession,
    get pdsEndpoint() {
      return oauthSession && requirePdsEndpoint();
    },
    requireUser() {
      if (!user) {
        throw new Error("Authproto requires a logged-in user.");
      }
      return user;
    },
    requireAccount() {
      if (!account) {
        throw new Error("Authproto requires a logged-in account.");
      }
      return account;
    },
    requireOAuthSession,
    requirePdsEndpoint,
  };
}

/**
 * Sends requests through the PDS of the logged in user. This means they will
 * have authentication status.
 */
export async function getLoggedInAgent(
  loggedInUser: NonNullable<App.Locals["loggedInUser"]>,
) {
  try {
    const agent = new AtpBaseClient(loggedInUser.fetchHandler);
    return agent;
  } catch {
    return null;
  }
}

/**
 * Sends requests directly to a user's PDS. Useful to retrieve records directly
 * from the sources.
 *
 * To create, edit or delete records make sure to pass in the full
 * "loggedInUser" rather than just its did, so authentication details are passed
 * through.
 */
export async function getPdsAgent(
  pdsOwner:
    | { didOrHandle: string }
    | { loggedInUser: NonNullable<App.Locals["loggedInUser"]> },
) {
  if ("loggedInUser" in pdsOwner) {
    return getLoggedInAgent(pdsOwner.loggedInUser);
  }
  try {
    const destination = await getPdsUrl({ didOrHandle: pdsOwner.didOrHandle });
    if (!destination) {
      return null;
    }
    const agent = new AtpBaseClient(destination);
    return agent;
  } catch {
    return null;
  }
}

/**
 * This agent sends requests to the BlueSky appview. If a loggedInUser is
 * present then it will send them through the users' PDS first to validate
 * authentication status.
 */
export async function getBlueskyAgent(user?: {
  loggedInUser: NonNullable<App.Locals["loggedInUser"]>;
}) {
  try {
    const agent = new AtpBaseClient(
      user ? user.loggedInUser.fetchHandler : "https://public.api.bsky.app/",
    );
    return agent;
  } catch {
    return null;
  }
}
