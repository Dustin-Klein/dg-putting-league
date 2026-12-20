/** @jest-environment node */
import { NextRequest } from "next/server";
import { redirect } from "next/navigation";
import { GET } from "../route";

const mockVerifyOtp = jest.fn();

jest.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { verifyOtp: mockVerifyOtp } }),
}));
jest.mock("next/navigation", () => ({
  redirect: jest.fn(() => { throw new Error("redirect"); }),
}));

const callback = "http://localhost/auth/confirm?token_hash=hash&type=recovery&next=";

it.each([
  ["https://evil.example", "/"],
  ["%2F%2Fevil.example", "/"],
  ["%2F%5Cevil.example", "/"],
  ["%2Fadmin%2Fleagues%3Fx%3D1%23y", "/admin/leagues?x=1#y"],
])("checks next=%s after verification", async (next, expected) => {
  mockVerifyOtp.mockResolvedValueOnce({ error: null });
  await expect(GET(new NextRequest(callback + next))).rejects.toThrow("redirect");
  expect(mockVerifyOtp).toHaveBeenCalledWith({ token_hash: "hash", type: "recovery" });
  expect(redirect).toHaveBeenLastCalledWith(expected);
});

it.each([
  ["", "/admin/leagues"],
  ["&next=https://evil.example", "/admin/leagues"],
  ["&next=%2Fplayers", "/players"],
])("sends a confirmed sign-up with %j to %s", async (query, expected) => {
  mockVerifyOtp.mockResolvedValueOnce({ error: null });
  const url = "http://localhost/auth/confirm?token_hash=hash&type=email" + query;
  await expect(GET(new NextRequest(url))).rejects.toThrow("redirect");
  expect(mockVerifyOtp).toHaveBeenLastCalledWith({ token_hash: "hash", type: "email" });
  expect(redirect).toHaveBeenLastCalledWith(expected);
});

it("keeps verification errors in a single query parameter", async () => {
  mockVerifyOtp.mockResolvedValueOnce({ error: { message: "Expired &next=/#" } });
  await expect(GET(new NextRequest(callback))).rejects.toThrow("redirect");
  expect(redirect).toHaveBeenLastCalledWith("/auth/error?error=Expired%20%26next%3D%2F%23");
});
