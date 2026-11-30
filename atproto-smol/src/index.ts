export {
  createClient,
  type AtProtoClient,
  type CreateClientOptions,
} from "./client.ts";
export { type AtProtoIdentity, type ResolveRequest } from "./identity.ts";
export { isAtprotoDid } from "./vendor/atproto-did.ts";
export {
  AtUri,
  assertAtUriString,
  ensureValidNsid,
  ensureValidRecordKey,
  isAtUriString,
  isValidHandle,
  type ParseAtUriStringOptions,
} from "./vendor/atproto-syntax.ts";
export {
  AtProtoError,
  AtProtoHandleNotFoundError,
  AtProtoHttpError,
  AtProtoIdentityError,
  AtProtoInvalidHandleError,
  AtProtoInvalidUriError,
  isRetryableError,
} from "./errors.ts";
