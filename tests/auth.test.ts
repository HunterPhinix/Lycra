import { describe, expect, it } from "vitest";
import { googleStart } from "../src/auth";
import {
  isBangladeshPhone,
  validateLogin,
  validateRegistration
} from "../src/validation";

describe("Google sign-in redirect", () => {
  it("uses the current app host when no redirect URI is configured", async () => {
    const url = new URL(
      await googleStart(
        {
          MASTER_DB_URL: "",
          MASTER_DB_TOKEN: "",
          GOOGLE_CLIENT_ID: "client-id",
          GOOGLE_OAUTH_ENABLED: "true"
        },
        new Headers(),
        "https://lycra.example/"
      )
    );

    expect(url.searchParams.get("redirect_uri")).toBe(
      "https://lycra.example/api/auth/google/callback"
    );
  });

  it("rejects Google sign-in while OAuth is disabled", async () => {
    await expect(
      googleStart(
        {
          MASTER_DB_URL: "",
          MASTER_DB_TOKEN: "",
          GOOGLE_CLIENT_ID: "client-id",
          GOOGLE_OAUTH_ENABLED: "false"
        },
        new Headers(),
        "https://lycra.example/"
      )
    ).rejects.toThrow("Google sign-in is not configured");
  });
});

describe("Bangladesh WhatsApp phone validation", () => {
  it("accepts valid mobile numbers and rejects invalid prefixes", () => {
    expect(isBangladeshPhone("01712345678")).toBe(true);
    expect(isBangladeshPhone("01912345678")).toBe(true);
    expect(isBangladeshPhone("01212345678")).toBe(false);
    expect(isBangladeshPhone("0171234567")).toBe(false);
  });
});

describe("registration validation", () => {
  const validShop = {
    shopName: "সবুজ স্টোর",
    ownerName: "রহিম",
    phone: "01712345678"
  };

  it("requires a strong password for password registration", () => {
    expect(
      validateRegistration({ ...validShop, password: "short" }, false).ok
    ).toBe(false);
    expect(
      validateRegistration(
        { ...validShop, password: "a-secure-password" },
        false
      ).ok
    ).toBe(true);
  });

  it("allows verified Google signup without requiring a password", () => {
    expect(validateRegistration(validShop, true).ok).toBe(true);
  });

  it("rejects invalid shop details for Google signup too", () => {
    expect(
      validateRegistration({ ...validShop, phone: "123" }, true).ok
    ).toBe(false);
  });
});

describe("login validation", () => {
  it("rejects empty credentials and accepts a generated ID", () => {
    expect(validateLogin({ userId: "", password: "" }).ok).toBe(false);
    expect(
      validateLogin({
        userId: "LYC-12345678",
        password: "sample-password"
      }).ok
    ).toBe(true);
  });
});
