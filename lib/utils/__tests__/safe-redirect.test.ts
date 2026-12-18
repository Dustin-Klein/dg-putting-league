import { safeInternalPath } from "../safe-redirect";

describe("safeInternalPath", () => {
  it.each(["/", "/admin/leagues?x=1#y"])("preserves %s", (path) => {
    expect(safeInternalPath(path)).toBe(path);
  });

  it("normalizes local paths", () => {
    expect(safeInternalPath("/admin/../leagues")).toBe("/leagues");
  });

  it.each([
    null, "", "relative", "http://evil.example", "https://evil.example",
    "//evil.example", "/\\evil.example", "\\\\evil.example", "/a\\b",
    "javascript:alert(1)", " /admin", "\t/admin", "/\n/evil", "/a\u0000b",
    "%2F%2Fevil", "/%2fevil", "/%5Cevil", "/%09/evil", "/a/..//evil",
    "/a/%2e%2e//evil",
  ])("rejects %j", (value) => {
    expect(safeInternalPath(value, "/fallback")).toBe("/fallback");
  });
});
