/** @jest-environment node */
import { NextRequest } from "next/server";
import { redirect } from "next/navigation";
import { logger } from "@/lib/utils/logger";
import { GET } from "../route";

const mockExchange = jest.fn();
let mockCookieValue: string | undefined;
const mockDeleteCookie = jest.fn();

jest.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (name === "auth_next" && mockCookieValue !== undefined ? { name, value: mockCookieValue } : undefined),
    delete: mockDeleteCookie,
  }),
}));

jest.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { exchangeCodeForSession: mockExchange } }),
}));
jest.mock("@/lib/utils/logger", () => ({
  ...jest.requireActual("@/lib/utils/logger"),
  logger: { warn: jest.fn() },
}));
jest.mock("next/navigation", () => ({
  redirect: jest.fn(() => { throw new Error("redirect"); }),
}));

async function expectRedirect(query: string, expected: string) {
  await expect(GET(new NextRequest("http://localhost/auth/callback" + query))).rejects.toThrow("redirect");
  expect(redirect).toHaveBeenCalledTimes(1);
  expect(redirect).toHaveBeenCalledWith(expected);
}

beforeEach(() => {
  jest.clearAllMocks();
  mockCookieValue = undefined;
});

it("exchanges the code, lands on /auth/landing and ignores any next parameter", async () => {
  mockExchange.mockResolvedValueOnce({ error: null });
  await expectRedirect("?code=abc&next=https%3A%2F%2Fevil.example", "/auth/landing");
  expect(mockExchange).toHaveBeenCalledWith("abc");
});

it("returns to the path from the auth_next cookie and clears it", async () => {
  mockCookieValue = "/players/42?claim=1";
  mockExchange.mockResolvedValueOnce({ error: null });
  await expectRedirect("?code=abc", "/players/42?claim=1");
  expect(mockDeleteCookie).toHaveBeenCalledWith({ name: "auth_next", path: "/auth/callback" });
});

it.each(["//evil.com", "https://evil.com", "/\\evil.com", "players"])(
  "falls back to /auth/landing for an unsafe cookie %s",
  async (value) => {
    mockCookieValue = value;
    mockExchange.mockResolvedValueOnce({ error: null });
    await expectRedirect("?code=abc", "/auth/landing");
    expect(mockDeleteCookie).toHaveBeenCalledTimes(1);
  },
);

it("clears the cookie on an error without following it", async () => {
  mockCookieValue = "/players/42";
  await expectRedirect("?error=server_error", "/auth/error?error=server_error");
  expect(mockDeleteCookie).toHaveBeenCalledWith({ name: "auth_next", path: "/auth/callback" });
});

it("logs a failed exchange without the code and shows a plain message", async () => {
  mockExchange.mockResolvedValueOnce({ error: new Error("PKCE code verifier not found in storage") });
  await expectRedirect("?code=secret-code", "/auth/error?error=Sign-in%20could%20not%20be%20completed");
  expect(logger.warn).toHaveBeenCalledWith(
    "Sign-in code exchange failed",
    expect.objectContaining({ message: "PKCE code verifier not found in storage" }),
  );
  expect(JSON.stringify(jest.mocked(logger.warn).mock.calls)).not.toContain("secret-code");
});

it.each([
  ["cancelling at Google", "?error=access_denied&error_description=", "/auth/login"],
  [
    "a refusal by Supabase",
    "?error=access_denied&error_code=user_banned&error_description=User+is+banned",
    "/auth/error?error=User%20is%20banned",
  ],
  [
    "another provider error",
    "?error=server_error&error_description=Unable+to+exchange",
    "/auth/error?error=Unable%20to%20exchange",
  ],
  [
    "special characters in the description",
    "?error=server_error&error_description=Bad+%26next%3D%2F%23",
    "/auth/error?error=Bad%20%26next%3D%2F%23",
  ],
  ["an error without a description", "?error=server_error", "/auth/error?error=server_error"],
  ["an error alongside a code", "?error=server_error&code=abc", "/auth/error?error=server_error"],
  ["a missing code", "", "/auth/error?error=No%20sign-in%20code"],
])("handles %s without exchanging", async (_name, query, expected) => {
  await expectRedirect(query, expected);
  expect(mockExchange).not.toHaveBeenCalled();
});
