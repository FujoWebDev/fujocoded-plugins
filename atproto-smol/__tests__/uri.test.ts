import { describe, expect, test } from "vitest";
import {
  AtProtoInvalidUriError,
  AtUri,
  assertAtUriString,
  ensureValidNsid,
  ensureValidRecordKey,
  isAtUriString,
  isAtprotoDid,
  isValidHandle,
} from "../src/index.ts";
import { COLLECTION, DID, HANDLE } from "./_setup.ts";

describe("AtUri", () => {
  test("splits an at:// URI into host, collection, and rkey", () => {
    const uri = new AtUri(`at://${DID}/${COLLECTION}/self`);
    expect(uri.host).toBe(DID);
    expect(uri.collection).toBe(COLLECTION);
    expect(uri.rkey).toBe("self");
    expect(uri.href).toBe(`at://${DID}/${COLLECTION}/self`);
  });

  test("accepts a handle host and the scheme-less form", () => {
    expect(new AtUri(`${HANDLE}/${COLLECTION}`).origin).toBe(`at://${HANDLE}`);
  });

  test("rejects garbage with a typed error", () => {
    expect(() => new AtUri("at://not a host/x")).toThrow(
      AtProtoInvalidUriError,
    );
    expect(() => new AtUri("at://-bad.test/x")).toThrow(AtProtoInvalidUriError);
  });

  test("prints no trailing slash and no empty fragment", () => {
    expect(new AtUri(`at://${DID}`).href).toBe(`at://${DID}`);
    expect(new AtUri(`at://${DID}/`).href).toBe(`at://${DID}`);
    expect(new AtUri(`at://${DID}/${COLLECTION}/`).href).toBe(
      `at://${DID}/${COLLECTION}`,
    );

    const uri = new AtUri(`at://${DID}/${COLLECTION}/self`);
    uri.hash = "#";
    expect(uri.href).toBe(`at://${DID}/${COLLECTION}/self`);
  });

  test("builds from anything that prints as a string", () => {
    const made = AtUri.make(new AtUri(`at://${DID}`).host, COLLECTION, 3);
    expect(made.href).toBe(`at://${DID}/${COLLECTION}/3`);
  });

  test("reads the DID only off a DID host", () => {
    expect(new AtUri(`at://${DID}/${COLLECTION}`).did).toBe(DID);
    expect(() => new AtUri(`at://${HANDLE}/${COLLECTION}`).did).toThrow(
      AtProtoInvalidUriError,
    );
  });

  test("refuses to set a record key that breaks the syntax", () => {
    const uri = new AtUri(`at://${DID}/${COLLECTION}/self`);
    for (const rkey of ["", ".", "..", "a/b", "a b", "a".repeat(513)]) {
      expect(() => {
        uri.rkey = rkey;
      }).toThrow(AtProtoInvalidUriError);
    }
    expect(uri.rkey).toBe("self");

    uri.rkey = "3jui7kd54zh2y";
    expect(uri.href).toBe(`at://${DID}/${COLLECTION}/3jui7kd54zh2y`);

    uri.unsafelySetRkey("a b");
    expect(uri.rkey).toBe("a b");
  });

  test("the safe getters validate what the parser let through", () => {
    const loose = new AtUri(`at://${DID}/not-an-nsid/a@b`);
    expect(loose.collection).toBe("not-an-nsid");
    expect(loose.rkey).toBe("a@b");
    expect(() => loose.collectionSafe).toThrow(AtProtoInvalidUriError);
    expect(() => loose.rkeySafe).toThrow(AtProtoInvalidUriError);

    const strict = new AtUri(`at://${DID}/${COLLECTION}/self`);
    expect(strict.collectionSafe).toBe(COLLECTION);
    expect(strict.rkeySafe).toBe("self");
  });
});

describe("AT URI string checks", () => {
  test.each([
    `at://${DID}`,
    `at://${HANDLE}/${COLLECTION}`,
    `at://${DID}/${COLLECTION}/self`,
    `at://${DID}/${COLLECTION}/self#/text`,
  ])("accept %s", (uri) => {
    expect(isAtUriString(uri)).toBe(true);
    expect(() => assertAtUriString(uri)).not.toThrow();
  });

  test.each([
    [`${DID}/${COLLECTION}/self`, 'ATURI must start with "at://"'],
    [`at://${DID}/${COLLECTION}/self/extra`, "more than two path segments"],
    [`at://${DID}/not_an_nsid/self`, "invalid collection"],
    ["at://-bad.test", "invalid authority"],
    [`at://${DID}/${COLLECTION}/a@b`, "invalid record key"],
  ])("refuse %s, saying why", (uri, why) => {
    expect(isAtUriString(uri)).toBe(false);
    expect(() => assertAtUriString(uri, { detailed: true })).toThrow(
      AtProtoInvalidUriError,
    );
    expect(() => assertAtUriString(uri, { detailed: true })).toThrow(why);
  });

  test("strict: false lets a looser record key through", () => {
    const uri = `at://${DID}/${COLLECTION}/a@b`;
    expect(isAtUriString(uri, { strict: false })).toBe(true);
  });
});

describe("ensureValidNsid and ensureValidRecordKey", () => {
  test("accept good values and refuse bad ones", () => {
    expect(() => ensureValidNsid(COLLECTION)).not.toThrow();
    expect(() => ensureValidNsid("com")).toThrow(AtProtoInvalidUriError);
    expect(() => ensureValidRecordKey("self")).not.toThrow();
    // A record key often becomes a file name, so "." and ".." matter most.
    for (const rkey of ["", ".", "..", "a/b"]) {
      expect(() => ensureValidRecordKey(rkey)).toThrow(AtProtoInvalidUriError);
    }
  });
});

describe("isValidHandle and isAtprotoDid", () => {
  test("isValidHandle accepts domain-shaped handles only", () => {
    expect(isValidHandle(HANDLE)).toBe(true);
    expect(isValidHandle("nodots")).toBe(false);
    expect(isValidHandle(`@${HANDLE}`)).toBe(false);
    expect(isValidHandle(DID)).toBe(false);
    expect(isValidHandle(undefined)).toBe(false);
  });

  test("isAtprotoDid accepts only the DID methods resolve() looks up", () => {
    expect(isAtprotoDid(DID)).toBe(true);
    expect(isAtprotoDid("did:web:example.com")).toBe(true);
    expect(
      isAtprotoDid("did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK"),
    ).toBe(false);
    expect(isAtprotoDid(HANDLE)).toBe(false);
    expect(isAtprotoDid(undefined)).toBe(false);
  });
});
