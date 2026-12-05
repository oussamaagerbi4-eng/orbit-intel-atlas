import { describe, expect, it } from "vitest";

import { isOfflineAllowedHost } from "@/lib/register-sw";

describe("offline support hosts", () => {
  it("is refused on Lovable previews", () => {
    expect(isOfflineAllowedHost("id-preview--94474813-6652-44c4-b37d-d571cb7d03fc.lovable.app")).toBe(false);
    expect(isOfflineAllowedHost("preview--tiu.lovable.app")).toBe(false);
    expect(isOfflineAllowedHost("project--94474813-dev.lovable.app")).toBe(false);
    expect(isOfflineAllowedHost("abc.lovableproject.com")).toBe(false);
  });

  it("is allowed on the published site and custom domains", () => {
    expect(isOfflineAllowedHost("tiu.lovable.app")).toBe(true);
    expect(isOfflineAllowedHost("tiu.example.com")).toBe(true);
    expect(isOfflineAllowedHost("preview-v2--shop.example.com")).toBe(true);
  });
});
