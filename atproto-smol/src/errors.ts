interface AtProtoErrorOptions {
  message: string;
  cause?: unknown;
}

export class AtProtoError extends Error {
  constructor({ message, cause }: AtProtoErrorOptions) {
    const options = cause === undefined ? undefined : { cause };
    super(message, options);
    this.name = "AtProtoError";
  }
}

/**
 * Check `xrpcError` before `status`: a missing record is a
 * `400 RecordNotFound` on a real PDS, but a `404` in some tooling.
 */
export class AtProtoHttpError extends AtProtoError {
  readonly status: number;
  readonly xrpcError?: string;

  constructor({
    message,
    status,
    xrpcError,
  }: {
    message: string;
    status: number;
    xrpcError?: string;
  }) {
    super({ message });
    this.name = "AtProtoHttpError";
    this.status = status;
    this.xrpcError = xrpcError;
  }
}

export class AtProtoIdentityError extends AtProtoError {
  constructor({ message, cause }: AtProtoErrorOptions) {
    super({ message, cause });
    this.name = "AtProtoIdentityError";
  }
}

export class AtProtoInvalidHandleError extends AtProtoIdentityError {
  readonly handle: string;

  constructor({ handle, reason }: { handle: string; reason?: string }) {
    super({
      message: reason
        ? `Not a valid handle: ${handle} (${reason})`
        : `Not a valid handle: ${handle}`,
    });
    this.name = "AtProtoInvalidHandleError";
    this.handle = handle;
  }
}

export class AtProtoInvalidUriError extends AtProtoError {
  readonly uri: string;
  readonly reason: string;

  constructor({
    uri,
    reason,
    cause,
  }: {
    uri: string;
    reason: string;
    cause?: unknown;
  }) {
    super({ message: `${reason}: ${uri}`, cause });
    this.name = "AtProtoInvalidUriError";
    this.uri = uri;
    this.reason = reason;
  }
}

export class AtProtoHandleNotFoundError extends AtProtoIdentityError {
  readonly handle: string;

  constructor({ handle }: { handle: string }) {
    super({ message: `Could not resolve a DID for ${handle}` });
    this.name = "AtProtoHandleNotFoundError";
    this.handle = handle;
  }
}

export class AtProtoIdentityTransportError extends AtProtoIdentityError {
  constructor({ message, cause }: AtProtoErrorOptions) {
    super({ message, cause });
    this.name = "AtProtoIdentityTransportError";
  }
}

/** True for transport failures, HTTP 5xx and 429, and `fetch()` network errors. */
export function isRetryableError(cause: unknown): boolean {
  if (cause instanceof AtProtoIdentityTransportError) {
    return true;
  }
  if (cause instanceof AtProtoHttpError) {
    return cause.status >= 500 || cause.status === 429;
  }
  if (cause instanceof AtProtoError) {
    return false;
  }
  // fetch() network failures reject with a plain TypeError.
  return cause instanceof TypeError;
}
