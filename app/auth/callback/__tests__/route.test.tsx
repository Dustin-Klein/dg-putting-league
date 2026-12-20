/** @jest-environment node */
import { NextRequest } from "next/server";
import { redirect } from "next/navigation";
import { logger } from "@/lib/utils/logger";
import { GET } from "../route";

const mockExchange = jest.fn();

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

beforeEach(() => jest.clearAllMocks());

it("exchanges the code and ignores any next parameter", async () => {
  mockExchange.mockResolvedValueOnce({ error: null });
  await expectRedirect("?code=abc&next=https%3A%2F%2Fevil.example", "/admin/leagues");
  expect(mockExchange).toHaveBeenCalledWith("abc");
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
