import {
  LOGGED_IN_HANDLE_TEMPLATE,
  REDIRECT_TO_REFERER_TEMPLATE,
  LOGGED_IN_DID_TEMPLATE,
} from "../index.js";
import { didToHandle } from "./auth.js";

// Splits at the first mark only: what comes after it may hold another one.
const splitAtFirst = ({ text, mark }: { text: string; mark: "?" | "#" }) => {
  const markStart = text.indexOf(mark);
  return markStart < 0
    ? { before: text, after: undefined }
    : { before: text.slice(0, markStart), after: text.slice(markStart + 1) };
};

interface RefererRedirect {
  redirectToBase: string;
  referer: string;
}

const fillReferer = ({ redirectToBase, referer }: RefererRedirect) => {
  // The first `#` ends the query, so the fragment is set aside and put back last.
  const { before: baseUrl, after: fragment } = splitAtFirst({
    text: redirectToBase,
    mark: "#",
  });
  const filledFragment =
    fragment === undefined
      ? ""
      : `#${fragment.replaceAll(REDIRECT_TO_REFERER_TEMPLATE, () => referer)}`;
  // The referer's own query only comes along when it fills the address itself.
  if (!baseUrl.includes(REDIRECT_TO_REFERER_TEMPLATE)) {
    return `${baseUrl}${filledFragment}`;
  }

  const { before: basePath, after: baseParams } = splitAtFirst({
    text: baseUrl,
    mark: "?",
  });
  const { before: refererBasePath, after: refererParams } = splitAtFirst({
    text: referer,
    mark: "?",
  });

  // Replace the referer template with the actual referer in the base path
  // of the redirectToBase
  // `replaceAll` reads `$&` and friends in a replacement string as commands,
  // and a referer can hold them. What a function returns is used as written.
  const processedBasePath = basePath.replaceAll(
    REDIRECT_TO_REFERER_TEMPLATE,
    () => refererBasePath,
  );

  const finalParams = new URLSearchParams(refererParams);

  if (baseParams) {
    const baseSearchParams = new URLSearchParams(baseParams);
    // Replace the referer template with the actual referer in the search params
    // of the given redirectToBase
    for (const [key, value] of baseSearchParams.entries()) {
      // URLSearchParams encodes the value when the URL is put together.
      finalParams.set(
        key,
        value.replaceAll(REDIRECT_TO_REFERER_TEMPLATE, () => referer),
      );
    }
  }

  // If there are any search params, return the base path with the search params
  // otherwise just return the base path
  const withParams =
    finalParams.size > 0
      ? `${processedBasePath}?${finalParams.toString()}`
      : processedBasePath;

  return `${withParams}${filledFragment}`;
};

const substituteUserTemplates = async (
  url: string,
  did: string,
): Promise<string> => {
  let result = url;

  if (result.includes(LOGGED_IN_DID_TEMPLATE)) {
    result = result.replaceAll(LOGGED_IN_DID_TEMPLATE, did);
  }

  if (result.includes(LOGGED_IN_HANDLE_TEMPLATE)) {
    const handle = await didToHandle(did);
    result = result.replaceAll(LOGGED_IN_HANDLE_TEMPLATE, handle);
  }

  return result;
};

/**
 * Fills in a redirect URL when nobody is logged in.
 *
 * Only `{referer}` can be filled in. A redirect that uses
 * `{loggedInUser.handle}` or `{loggedInUser.did}` goes to `/` instead, since
 * there's no login to fill them in.
 */
export const getLoggedOutRedirectUrl = (redirect: RefererRedirect) => {
  if (
    redirect.redirectToBase.includes(LOGGED_IN_DID_TEMPLATE) ||
    redirect.redirectToBase.includes(LOGGED_IN_HANDLE_TEMPLATE)
  ) {
    return "/";
  }
  return fillReferer(redirect) || "/";
};

/**
 * Replace all the template variables in the redirect URL with the actual values.
 */
export const getRedirectUrl = async (
  redirect: RefererRedirect & { did: string },
) => {
  const redirectTo = await substituteUserTemplates(
    fillReferer(redirect),
    redirect.did,
  );

  // Empty {referer} substitution or an empty custom redirect should still land somewhere.
  return redirectTo || "/";
};
