/**
 * Vendored from bluesky-social/atproto, `packages/syntax`
 * (npm `@atproto/syntax@0.7.9`, MIT). Folded in from:
 *
 *   lib/result.ts     `Result`, `Success`, `Failure`, `success`, `failure`
 *   handle.ts         `ensureValidHandle`, `ensureValidHandleRegex`,
 *                     `normalizeHandle`, `isValidHandle`
 *   did.ts            `ensureValidDidRegex`, `isValidDid`
 *   nsid.ts           `validateNsidRegex`, `ensureValidNsidRegex`,
 *                     `isValidNsid`
 *   recordkey.ts      `ensureValidRecordKey`, `isValidRecordKey`
 *   at-identifier.ts  `isDidIdentifier`, `isAtIdentifierString`,
 *                     `assertAtIdentifierString`
 *   aturi_validation.ts  `ParseAtUriStringOptions`, `isAtUriString`,
 *                     `assertAtUriString`, `parseAtUriString`
 *   aturi.ts          `Stringifiable`, `AtUri`
 *
 * Every local change is marked inline with `// CHANGED:`. In summary:
 *
 *   1. `InvalidHandleError` ⇒ `AtprotoInvalidHandleError` (with the handle
 *      attached); DID, NSID, record key, and AT URI syntax errors ⇒
 *      `AtprotoInvalidUriError`.
 *   2. `AtUri.collectionSafe` and the `AtUri.collection` setter validate
 *      with the regex NSID check; the verbose `validateNsid` with per-rule
 *      messages is not included. Upstream now marks `ensureValidNsidRegex`
 *      `@deprecated` in favour of that verbose check, but the two accept
 *      and reject the same strings.
 *   3. Deprecated and unused exports are not included. That covers the
 *      legacy `ensureValidAtIdentifier` alias: `AtUri` calls
 *      `assertAtIdentifierString` by its current name.
 *   4. Types are inlined from the upstream `.d.ts` files, with the
 *      template-literal string types (`DidString`, `HandleString`,
 *      `AtIdentifierString`, `NsidString`, `RecordKeyString`,
 *      `AtUriString`) written as plain `string`, so the generic
 *      `asserts input is I & …` signatures become `void` / `boolean`.
 *   5. `ensureValidNsidRegex` is exported as `ensureValidNsid`, the name
 *      callers know; see 2 for why the two are interchangeable.
 *   6. `parseAtUriString` returns the matched parts as plain strings rather
 *      than upstream's `AtUriParts`, and is not exported.
 */

// CHANGED: upstream imports and error classes, kept for reference.
// import { type Result, failure, success } from "./lib/result.js";
// import { ensureValidDidRegex, isValidDid } from "./did.js";
// import { InvalidHandleError, ensureValidHandleRegex, isValidHandle } from "./handle.js";
// import { ensureValidAtIdentifier, isDidIdentifier } from "./at-identifier.js";
// import { InvalidDidError } from "./did.js";
// import { ensureValidNsid } from "./nsid.js";
// import { ensureValidRecordKey } from "./recordkey.js";
// export class InvalidHandleError extends Error {}
// export class InvalidDidError extends Error {}
// export class InvalidNsidError extends Error {}
// export class InvalidRecordKeyError extends Error {}
// CHANGED: the error classes are `AtProto*` in this package; aliased here so
// the vendored body stays byte-close to upstream.
import {
  AtProtoInvalidHandleError as AtprotoInvalidHandleError,
  AtProtoInvalidUriError as AtprotoInvalidUriError,
} from "../errors.ts";

// ------------------------------------------------------------ lib/result.ts

type Result<T> = Success<T> | Failure;

type Success<T> = { success: true; value: T };
function success<T>(value: T): Success<T> {
  return { success: true, value };
}

type Failure = { success: false; message: string };
function failure(message: string): Failure {
  return { success: false, message };
}

// ---------------------------------------------------------------- handle.ts

// CHANGED: every `throw new InvalidHandleError(message)` below is
// `throw invalidHandle(input, message)`.
const invalidHandle = (handle: string, reason: string) =>
  new AtprotoInvalidHandleError({ handle, reason });

// Handle constraints, in English:
//  - must be a possible domain name
//    - RFC-1035 is commonly referenced, but has been updated. eg, RFC-3696,
//      section 2. and RFC-3986, section 3. can now have leading numbers (eg,
//      4chan.org)
//    - "labels" (sub-names) are made of ASCII letters, digits, hyphens
//    - can not start or end with a hyphen
//    - TLD (last component) should not start with a digit
//    - can't end with a hyphen (can end with digit)
//    - each segment must be between 1 and 63 characters (not including any periods)
//    - overall length can't be more than 253 characters
//    - separated by (ASCII) periods; does not start or end with period
//    - case insensitive
//    - domains (handles) are equal if they are the same lower-case
//    - punycode allowed for internationalization
//  - no whitespace, null bytes, joining chars, etc
//  - does not validate whether domain or TLD exists, or is a reserved or
//    special TLD (eg, .onion or .local)
//  - does not validate punycode
export function ensureValidHandle(input: string): void {
  // check that all chars are boring ASCII
  if (!/^[a-zA-Z0-9.-]*$/.test(input)) {
    throw invalidHandle(
      input,
      "Disallowed characters in handle (ASCII letters, digits, dashes, periods only)",
    );
  }

  if (input.length > 253) {
    throw invalidHandle(input, "Handle is too long (253 chars max)");
  }

  const labels = input.split(".");
  if (labels.length < 2) {
    throw invalidHandle(input, "Handle domain needs at least two parts");
  }
  for (let i = 0; i < labels.length; i++) {
    const l = labels[i]!;
    if (l.length < 1) {
      throw invalidHandle(input, "Handle parts can not be empty");
    }
    if (l.length > 63) {
      throw invalidHandle(input, "Handle part too long (max 63 chars)");
    }
    if (l.endsWith("-") || l.startsWith("-")) {
      throw invalidHandle(
        input,
        "Handle parts can not start or end with hyphens",
      );
    }
    if (i + 1 === labels.length && !/^[a-zA-Z]/.test(l)) {
      throw invalidHandle(
        input,
        "Handle final component (TLD) must start with ASCII letter",
      );
    }
  }
}

// simple regex translation of above constraints
const HANDLE_REGEX =
  /^([a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/;

function ensureValidHandleRegex(input: string): void {
  if (input.length > 253) {
    throw invalidHandle(input, "Handle is too long (253 chars max)");
  }
  if (!HANDLE_REGEX.test(input)) {
    throw invalidHandle(input, "Handle didn't validate via regex");
  }
}

export function normalizeHandle(handle: string): string {
  return handle.toLowerCase();
}

export function isValidHandle(input: unknown): boolean {
  return (
    typeof input === "string" && input.length <= 253 && HANDLE_REGEX.test(input)
  );
}

// ------------------------------------------------------------------- did.ts

const DID_REGEX = /^did:[a-z]+:[a-zA-Z0-9._:%-]*[a-zA-Z0-9._-]$/;

// CHANGED: `InvalidDidError(message)` ⇒ `AtprotoInvalidUriError`.
function ensureValidDidRegex(input: string): void {
  // simple regex to enforce most constraints via just regex and length.
  // hand wrote this regex based on above constraints
  if (!DID_REGEX.test(input)) {
    // CHANGED: upstream line kept for reference.
    // throw new InvalidDidError("DID didn't validate via regex");
    throw new AtprotoInvalidUriError({
      uri: input,
      reason: "DID didn't validate via regex",
    });
  }

  if (input.length > 2048) {
    // CHANGED: upstream line kept for reference.
    // throw new InvalidDidError("DID is too long (2048 chars max)");
    throw new AtprotoInvalidUriError({
      uri: input,
      reason: "DID is too long (2048 chars max)",
    });
  }
}

function isValidDid(input: unknown): boolean {
  return (
    typeof input === "string" && input.length <= 2048 && DID_REGEX.test(input)
  );
}

// ------------------------------------------------------------------ nsid.ts

/*
Grammar:

alpha     = "a" / "b" / ... / "z" / "A" / "B" / ... / "Z"
number    = "1" / "2" / "3" / "4" / "5" / "6" / "7" / "8" / "9" / "0"
delim     = "."
segment   = alpha *( alpha / number / "-" )
authority = segment *( delim segment )
name      = alpha *( alpha / number )
nsid      = authority delim name

*/

// CHANGED: upstream marks this `@deprecated` in favour of `ensureValidNsid`
// (see header, 2); `InvalidNsidError(message)` ⇒ `AtprotoInvalidUriError`.
function ensureValidNsidRegex(nsid: string): void {
  const result = validateNsidRegex(nsid);
  // CHANGED: upstream line kept for reference.
  // if (!result.success) throw new InvalidNsidError(result.message);
  if (!result.success)
    throw new AtprotoInvalidUriError({ uri: nsid, reason: result.message });
}

// CHANGED: exported under upstream's name for the detailed check (see
// header, 5).
export { ensureValidNsidRegex as ensureValidNsid };

function isValidNsid(input: unknown): boolean {
  // Since the regex version is more performant for valid NSIDs, we use it when
  // we don't care about error details.
  return typeof input === "string" && validateNsidRegex(input).success;
}

/**
 * Regexp based validation that behaves identically to the previous code but
 * provides less detailed error messages (while being 20% to 50% faster).
 */
function validateNsidRegex(value: string): Result<string> {
  if (value.length > 253 + 1 + 63) {
    return failure("NSID is too long (317 chars max)");
  }

  if (
    // Fast check for small values
    value.length < 5 ||
    !/^[a-zA-Z](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+(?:\.[a-zA-Z](?:[a-zA-Z0-9]{0,62})?)$/.test(
      value,
    )
  ) {
    return failure("NSID didn't validate via regex");
  }

  return success(value);
}

// ------------------------------------------------------------- recordkey.ts

const RECORD_KEY_MAX_LENGTH = 512;
const RECORD_KEY_MIN_LENGTH = 1;
const RECORD_KEY_INVALID_VALUES = new Set([".", ".."]);
const RECORD_KEY_REGEX = /^[a-zA-Z0-9_~.:-]{1,512}$/;

// https://atproto.com/specs/record-key#record-key-syntax
// Regardless of the type, Record Keys must fulfill some baseline syntax constraints:
// - restricted to a subset of ASCII characters -- the allowed characters are
//   alphanumeric (A-Za-z0-9), period, dash, underscore, colon, or tilde (.-_:~)
// - must have at least 1 and at most 512 characters
// - the specific record key values . and .. are not allowed
// - must be a permissible part of repository MST path string (the above
//   constraints satisfy this condition)
// - must be permissible to include in a path component of a URI (following
//   RFC-3986, section 3.3). The above constraints satisfy this condition, by
//   matching the "unreserved" characters allowed in generic URI paths.

// CHANGED: every `throw new InvalidRecordKeyError(message)` below is
// `throw invalidRecordKey(input, message)`.
const invalidRecordKey = (rkey: string, reason: string) =>
  new AtprotoInvalidUriError({ uri: rkey, reason });

export function ensureValidRecordKey(input: string): void {
  if (
    input.length > RECORD_KEY_MAX_LENGTH ||
    input.length < RECORD_KEY_MIN_LENGTH
  ) {
    throw invalidRecordKey(
      input,
      `record key must be ${RECORD_KEY_MIN_LENGTH} to ${RECORD_KEY_MAX_LENGTH} characters`,
    );
  }
  if (RECORD_KEY_INVALID_VALUES.has(input)) {
    throw invalidRecordKey(input, 'record key can not be "." or ".."');
  }
  // simple regex to enforce most constraints via just regex and length.
  if (!RECORD_KEY_REGEX.test(input)) {
    throw invalidRecordKey(input, "record key syntax not valid (regex)");
  }
}

function isValidRecordKey(input: unknown): boolean {
  return (
    typeof input === "string" &&
    input.length >= RECORD_KEY_MIN_LENGTH &&
    input.length <= RECORD_KEY_MAX_LENGTH &&
    RECORD_KEY_REGEX.test(input) &&
    !RECORD_KEY_INVALID_VALUES.has(input)
  );
}

// --------------------------------------------------------- at-identifier.ts

/**
 * Discriminates a DID from a valid at-identifier string.
 *
 * @return `true` if the identifier is a DID, `false` otherwise
 */
function isDidIdentifier(id: string): boolean {
  return id.startsWith("did:");
}

/**
 * Type guard that checks if a value is a valid at-identifier format string.
 */
function isAtIdentifierString(input: unknown): boolean {
  if (!input || typeof input !== "string") {
    return false;
  } else if (input.startsWith("did:")) {
    return isValidDid(input);
  } else {
    return isValidHandle(input);
  }
}

/**
 * Validates that a string is a valid at-identifier format string, throwing
 * an error if it is not.
 */
function assertAtIdentifierString(input: unknown): asserts input is string {
  try {
    if (!input || typeof input !== "string") {
      throw new TypeError("Identifier must be a non-empty string");
    } else if (input.startsWith("did:")) {
      ensureValidDidRegex(input);
    } else {
      ensureValidHandleRegex(input);
    }
  } catch (cause) {
    // CHANGED: `InvalidHandleError` ⇒ `AtprotoInvalidUriError`.
    // throw new InvalidHandleError("Invalid DID or handle", { cause });
    throw new AtprotoInvalidUriError({
      uri: String(input),
      reason: "Invalid DID or handle",
      cause,
    });
  }
}

// ------------------------------------------------------ aturi_validation.ts

export type ParseAtUriStringOptions = {
  /**
   * If true, the parser will enforce that the record key (rkey) part of the URI
   * is a valid record key (validated by {@link isValidRecordKey}). If false,
   * any non-empty string of allowed chars will be accepted as a record key.
   *
   * @default true
   */
  strict?: boolean;
  /**
   * If true, the parser will return detailed error messages for why a string is
   * not a valid AT URI. This option has no effect on the behavior of
   * {@link isAtUriString}, which will always return false for invalid strings
   * regardless of this option.
   *
   * @default false
   */
  detailed?: boolean;
};

/**
 * Type guard that checks if a value is a valid AT URI string.
 */
export function isAtUriString(
  input: unknown,
  options?: Omit<ParseAtUriStringOptions, "detailed">,
): boolean {
  return parseAtUriString(input, options).success;
}

/**
 * Assert the validity of an AT URI string, throwing an error if the
 * {@link input} is not a valid AT URI.
 */
export function assertAtUriString(
  input: unknown,
  options?: ParseAtUriStringOptions,
): void {
  // Optimistically use faster isAtUriString(), throwing a detailed error only
  // in case of failure. This check, and the fact that the code after it always
  // throws, also ensures that isAtUriString() and assertAtUriString()'s
  // behavior are always consistent.
  const result = parseAtUriString(input, options);
  if (!result.success) {
    // CHANGED: `InvalidAtUriError(message)` ⇒ `AtprotoInvalidUriError`.
    // throw new InvalidAtUriError(result.message);
    throw new AtprotoInvalidUriError({
      uri: String(input),
      reason: result.message,
    });
  }
}

const INVALID_CHAR_REGEXP = /[^a-zA-Z0-9._~:@!$&'()*+,;=%/\\[\]#?-]/;
const AT_URI_REGEXP =
  /^(?<uri>at:\/\/(?<authority>[^/?#\s]+)(?:\/(?<collection>[^/?#\s]+)(?:\/(?<rkey>[^/?#\s]+))?)?(?<trailingSlash>\/)?)(?:\?(?<query>[^#\s]*))?(?:#(?<hash>[^\s]*))?$/;

/**
 * Parses a valid AT URI string into its parts, or returns a failure with a
 * detailed error message if the string is not a valid AT URI.
 */
// CHANGED: returns the regex groups (see header, 6).
function parseAtUriString(
  input: unknown,
  options?: ParseAtUriStringOptions,
): Result<Partial<Record<string, string>>> {
  if (typeof input !== "string") {
    return failure("ATURI must be a string");
  }

  if (input.length > 8192) {
    return failure("ATURI exceeds maximum length");
  }

  const invalidChar = input.match(INVALID_CHAR_REGEXP);
  if (invalidChar) {
    return failure("Disallowed characters in ATURI (ASCII)");
  }

  const match = input.match(AT_URI_REGEXP);
  const groups: Partial<Record<string, string>> | undefined = match?.groups;

  if (!groups) {
    // Regex validation failed, but we don't know exactly why. Provide more
    // detailed error messages if the "detailed" option is set, falling back to
    // a generic error.
    if (options?.detailed) {
      if (!input.startsWith("at://")) {
        return failure('ATURI must start with "at://"');
      }

      if (input.includes(" ")) {
        return failure("ATURI can not contain spaces");
      }

      if (input.includes("//", 5)) {
        return failure("ATURI can not have empty path segments");
      }

      const pathStart = input.indexOf("/", 5); // after "at://"
      if (pathStart !== -1) {
        const fragmentIndex = input.indexOf("#");
        const pathEnd = fragmentIndex !== -1 ? fragmentIndex : input.length;
        const secondSlash = input.indexOf("/", pathStart + 1);
        if (secondSlash !== -1 && secondSlash !== pathEnd - 1) {
          return failure("ATURI can not have more than two path segments");
        }
      }
    }

    return failure("ATURI does not match expected format");
  }

  // @NOTE Percent-encoding is allowed by the AT URI specification, but any
  // percent-encoded characters appearing in the collection NSID or record key
  // will effectively be rejected by the isValidNsid and isValidRecordKey
  // validators. Since these values are defined to be plain ASCII identifiers,
  // this legacy behavior is beneficial: it ensures that normalized
  // (non-percent-encoded) values are always used, as prescribed by the spec.

  if (!isAtIdentifierString(groups.authority)) {
    return failure("ATURI has invalid authority");
  }

  if (groups.collection != null && !isValidNsid(groups.collection)) {
    return failure("ATURI has invalid collection");
  }

  if (groups.hash != null) {
    const result = parseJsonPointer(groups.hash, options);
    if (result.success) {
      groups.hash = result.value;
    } else {
      return failure(`ATURI has invalid fragment (${result.message})`);
    }
  }

  if (options?.strict !== false) {
    if (groups.trailingSlash != null) {
      return failure("ATURI can not have a trailing slash");
    }

    if (groups.query != null) {
      return failure("ATURI query part is not allowed");
    }

    if (groups.rkey != null && !isValidRecordKey(groups.rkey)) {
      return failure("ATURI has invalid record key");
    }
  }

  return success(groups);
}

const BASIC_JSON_POINTER_REGEXP = /^\/[a-zA-Z0-9._~:@!$&')(*+,;=%[\]/-]*$/;

/**
 * Checks if a string is a valid JSON pointer (RFC-6901) with the allowed chars
 * for ATURI fragments. This is a very loose validation that only checks the
 * basic syntax and charset.
 */
function parseJsonPointer(
  value: string,
  options?: ParseAtUriStringOptions,
): Result<string> {
  if (!BASIC_JSON_POINTER_REGEXP.test(value)) {
    return failure("Invalid JSON pointer");
  }

  const result = parsePercentEncoding(value);

  // In non-strict mode, we allow invalid percent-encoding in the fragment
  if (!result.success && options?.strict === false) {
    return success(value);
  }

  return result;
}

function parsePercentEncoding(value: string): Result<string> {
  try {
    return success(decodeURIComponent(value));
  } catch {
    // decodeURIComponent throws if the percent-encoding is invalid (e.g. "%FF")
    return failure("Invalid percent-encoding");
  }
}

// ----------------------------------------------------------------- aturi.ts

type Stringifiable = { toString: () => string };

const ATP_URI_REGEX =
  // proto-    --did--------------   --name----------------   --path----   --query--   --hash--
  /^(at:\/\/)?((?:did:[a-z0-9:%-]+)|(?:[a-z0-9][a-z0-9.:-]*))(\/[^?#\s]*)?(\?[^#\s]+)?(#[^\s]+)?$/i;
//                       --path-----   --query--  --hash--
const RELATIVE_REGEX = /^(\/[^?#\s]*)?(\?[^#\s]+)?(#[^\s]+)?$/i;

interface ParsedOutput {
  hash?: string;
  host: string;
  pathname?: string;
  searchParams: URLSearchParams;
}

interface ParsedRelativeOutput {
  hash?: string;
  pathname?: string;
  searchParams: URLSearchParams;
}

export class AtUri {
  hash: string;
  host: string;
  pathname: string;
  searchParams: URLSearchParams;

  constructor(uri: string, base?: string | AtUri) {
    const parsed =
      base !== undefined
        ? typeof base === "string"
          ? Object.assign(parse(base), parseRelative(uri))
          : Object.assign({ host: base.host }, parseRelative(uri))
        : parse(uri);

    // CHANGED: upstream calls the legacy `ensureValidAtIdentifier` alias.
    // ensureValidAtIdentifier(parsed.host);
    assertAtIdentifierString(parsed.host);

    this.hash = parsed.hash ?? "";
    this.host = parsed.host;
    this.pathname = parsed.pathname ?? "";
    this.searchParams = parsed.searchParams;
  }

  static make(handleOrDid: Stringifiable, collection?: Stringifiable): AtUri;
  static make(
    handleOrDid: Stringifiable,
    collection: Stringifiable,
    rkey?: Stringifiable,
  ): AtUri;
  static make(
    handleOrDid: Stringifiable,
    collection?: Stringifiable,
    rkey?: Stringifiable,
  ): AtUri {
    let str = String(handleOrDid);
    if (collection) str += `/${collection}`;
    if (rkey) str += `/${rkey}`;
    return new AtUri(str);
  }

  get protocol(): string {
    return "at:";
  }

  get origin(): string {
    return `at://${this.host}`;
  }

  get did(): string {
    const { host } = this;
    if (isDidIdentifier(host)) return host;
    // CHANGED: `InvalidDidError` ⇒ `AtprotoInvalidUriError`.
    // throw new InvalidDidError(`AtUri "${this}" does not have a DID hostname`);
    throw new AtprotoInvalidUriError({
      uri: this.toString(),
      reason: "AtUri does not have a DID hostname",
    });
  }

  get hostname(): string {
    return this.host;
  }

  set hostname(v: string) {
    // CHANGED: upstream calls the legacy `ensureValidAtIdentifier` alias.
    // ensureValidAtIdentifier(v);
    assertAtIdentifierString(v);
    this.host = v;
  }

  get search(): string {
    return this.searchParams.toString();
  }

  set search(v: string) {
    this.searchParams = new URLSearchParams(v);
  }

  get collection(): string {
    return this.pathname.split("/").filter(Boolean)[0] || "";
  }

  get collectionSafe(): string {
    const { collection } = this;
    // CHANGED: `ensureValidNsid` ⇒ `ensureValidNsidRegex`.
    // ensureValidNsid(collection);
    ensureValidNsidRegex(collection);
    return collection;
  }

  set collection(v: string) {
    // CHANGED: `ensureValidNsid` ⇒ `ensureValidNsidRegex`.
    // ensureValidNsid(v);
    ensureValidNsidRegex(v);
    this.unsafelySetCollection(v);
  }

  unsafelySetCollection(v: string): void {
    const parts = this.pathname.split("/").filter(Boolean);
    parts[0] = v;
    this.pathname = parts.join("/");
  }

  get rkey(): string {
    return this.pathname.split("/").filter(Boolean)[1] || "";
  }

  get rkeySafe(): string {
    const { rkey } = this;
    ensureValidRecordKey(rkey);
    return rkey;
  }

  set rkey(v: string) {
    ensureValidRecordKey(v);
    this.unsafelySetRkey(v);
  }

  unsafelySetRkey(v: string): void {
    const parts = this.pathname.split("/").filter(Boolean);
    parts[0] ||= "undefined";
    parts[1] = v;
    this.pathname = parts.join("/");
  }

  get href(): string {
    return this.toString();
  }

  toString(): string {
    let pathname = this.pathname;
    if (pathname && !pathname.startsWith("/")) {
      pathname = `/${pathname}`;
    }
    while (pathname.endsWith("/")) {
      pathname = pathname.slice(0, -1);
    }
    let qs = "";
    if (this.searchParams.size) {
      qs = `?${this.searchParams.toString()}`;
    }
    // @NOTE We keep the hash as-is, even if it doesn't start with a '/'.
    let fragment = this.hash;
    if (fragment === "#") {
      fragment = "";
    } else if (fragment && !fragment.startsWith("#")) {
      fragment = `#${fragment}`;
    }
    return `at://${this.host}${pathname}${qs}${fragment}`;
  }
}

function parse(str: string): ParsedOutput {
  const match = str.match(ATP_URI_REGEX);
  if (!match) {
    // CHANGED: `Error` ⇒ `AtprotoInvalidUriError`.
    // throw new Error(`Invalid AT uri: ${str}`);
    throw new AtprotoInvalidUriError({ uri: str, reason: "Invalid AT uri" });
  }
  return {
    host: match[2]!,
    hash: match[5],
    pathname: match[3],
    searchParams: new URLSearchParams(match[4]),
  };
}

function parseRelative(str: string): ParsedRelativeOutput {
  const match = str.match(RELATIVE_REGEX);
  if (!match) {
    // CHANGED: `Error` ⇒ `AtprotoInvalidUriError`.
    // throw new Error(`Invalid path: ${str}`);
    throw new AtprotoInvalidUriError({ uri: str, reason: "Invalid path" });
  }
  return {
    hash: match[3],
    pathname: match[1],
    searchParams: new URLSearchParams(match[2]),
  };
}
