import { describe, expect, test } from "vitest";
import {
  AtProtoHttpError,
  AtProtoIdentityError,
  isRetryableError,
} from "../src/index.ts";
import { AtProtoIdentityTransportError } from "../src/errors.ts";

describe("isRetryableError", () => {
  test.each([
    [new AtProtoHttpError({ message: "server", status: 503 }), true],
    [new AtProtoHttpError({ message: "rate limited", status: 429 }), true],
    [new AtProtoHttpError({ message: "request", status: 400 }), false],
    [new AtProtoHttpError({ message: "redirected", status: 302 }), false],
    [new AtProtoIdentityTransportError({ message: "offline" }), true],
    [new AtProtoIdentityError({ message: "invalid identity" }), false],
    [new TypeError("network"), true],
    [new Error("application"), false],
  ])("classifies %s as retryable=%s", (error, expected) => {
    expect(isRetryableError(error)).toBe(expected);
  });
});
