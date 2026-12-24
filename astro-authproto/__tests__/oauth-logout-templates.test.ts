import { afterEach, describe, expect, test, vi } from "vitest";

import { POST } from "../src/routes/oauth/logout.ts";
import { createSession, redirect } from "./support/session.ts";

// The shared test config redirects to "/" after logout; these tests need the
// templated defaults a real site gets.
const config = vi.hoisted(() => ({ redirectAfterLogout: "{referer}" }));
vi.mock("fujocoded:authproto/config", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  get redirectAfterLogout() {
    return config.redirectAfterLogout;
  },
}));

const logoutWithoutLogin = (referer?: string) =>
  POST({
    request: new Request("http://127.0.0.1:4321/oauth/logout", {
      method: "POST",
      body: new URLSearchParams(),
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        ...(referer && { referer }),
      },
    }),
    session: createSession(),
    redirect,
  } as Parameters<typeof POST>[0]);

describe("oauth logout without a login grant", () => {
  afterEach(() => {
    config.redirectAfterLogout = "{referer}";
  });

  test("fills the referer template instead of redirecting to it literally", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await logoutWithoutLogin("http://127.0.0.1:4321/start");
    expect(response.headers.get("location")).toBe(
      "http://127.0.0.1:4321/start",
    );
  });

  test("falls back to / when there is no referer", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await logoutWithoutLogin();
    expect(response.headers.get("location")).toBe("/");
  });

  test("falls back to / when the redirect needs a logged-in account", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    config.redirectAfterLogout = "/profile/{loggedInUser.handle}";
    const response = await logoutWithoutLogin("http://127.0.0.1:4321/start");
    expect(response.headers.get("location")).toBe("/");
  });
});
