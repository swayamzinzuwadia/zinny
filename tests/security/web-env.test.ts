/**
 * Production secrets: the app refuses to serve in production until the secrets it would
 * otherwise replace with public development constants are set.
 */
import { describe, expect, it } from "vitest";
import { isProductionServer, productionSecretProblems } from "@/server/security/env";

const GOOD = {
  NODE_ENV: "production",
  AUTH_SECRET: "a".repeat(48),
  CRON_SECRET: "b".repeat(40),
  KYC_ENCRYPTION_KEY: "0123456789abcdef".repeat(4),
  APP_URL: "https://app.zinny.in",
  SITE_FALLBACK_DOMAIN: "campus-sites.in",
};
const names = (env: Record<string, string | undefined>) => productionSecretProblems(env).map((p) => p.name);

describe("productionSecretProblems", () => {
  it("is happy with every secret set", () => {
    expect(productionSecretProblems(GOOD)).toEqual([]);
    // A base64 key of 32 bytes works too, as the KYC module reads it.
    expect(names({ ...GOOD, KYC_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64") })).toEqual([]);
  });

  it("needs AUTH_SECRET and CRON_SECRET, at least 32 characters each", () => {
    expect(names({ ...GOOD, AUTH_SECRET: undefined })).toEqual(["AUTH_SECRET"]);
    expect(names({ ...GOOD, AUTH_SECRET: "   " })).toEqual(["AUTH_SECRET"]);
    expect(names({ ...GOOD, CRON_SECRET: "short" })).toEqual(["CRON_SECRET"]);
  });

  it("needs a 32-byte KYC_ENCRYPTION_KEY, except on a demo deployment", () => {
    expect(names({ ...GOOD, KYC_ENCRYPTION_KEY: undefined })).toEqual(["KYC_ENCRYPTION_KEY"]);
    expect(names({ ...GOOD, KYC_ENCRYPTION_KEY: "abc" })).toEqual(["KYC_ENCRYPTION_KEY"]);
    expect(names({ ...GOOD, KYC_ENCRYPTION_KEY: "zz".repeat(32) })).toEqual(["KYC_ENCRYPTION_KEY"]);
    expect(names({ ...GOOD, KYC_ENCRYPTION_KEY: undefined, ZINNY_DEMO: "1" })).toEqual([]);
  });

  it("needs RAZORPAY_WEBHOOK_SECRET once live Razorpay keys are set", () => {
    expect(names({ ...GOOD, RAZORPAY_KEY_ID: "rzp_live_x" })).toEqual(["RAZORPAY_WEBHOOK_SECRET"]);
    expect(names({ ...GOOD, RAZORPAY_KEY_ID: "rzp_live_x", RAZORPAY_WEBHOOK_SECRET: "whsec" })).toEqual([]);
  });

  it("needs APP_URL wherever the host doesn't give the app's address itself, and checks it when it is set", () => {
    // Without it, pages that build links (joining codes, the website connection, emails) fail one by one.
    expect(productionSecretProblems({ ...GOOD, APP_URL: undefined })).toEqual([
      { name: "APP_URL", problem: "missing (Zinny's own address; links in emails, joining codes and the website connection are built from it)" },
    ]);
    expect(names({ ...GOOD, APP_URL: "  " })).toEqual(["APP_URL"]);
    // Vercel says what the address is, so APP_URL stays optional there.
    expect(names({ ...GOOD, APP_URL: undefined, VERCEL_PROJECT_PRODUCTION_URL: "zinny.vercel.app" })).toEqual([]);
    expect(names({ ...GOOD, APP_URL: undefined, VERCEL_URL: "zinny-git-main.vercel.app" })).toEqual([]);
    expect(names({ ...GOOD, APP_URL: "app.zinny.in" })).toEqual(["APP_URL"]);
    expect(names({ ...GOOD, APP_URL: "ftp://app.zinny.in" })).toEqual(["APP_URL"]);
    expect(names({ ...GOOD, APP_URL: "https://app.zinny.in/learn" })).toEqual(["APP_URL"]);
    expect(names({ ...GOOD, APP_URL: "https://app.zinny.in/" })).toEqual([]);
  });

  it("checks SITE_FALLBACK_DOMAIN when it is set: a bare domain without the word zinny (without it, no institute can be made white label)", () => {
    expect(names({ ...GOOD, SITE_FALLBACK_DOMAIN: undefined })).toEqual([]);
    for (const bad of ["sites.zinny.in", "ZinnySites.com", "https://campus-sites.in", "campus-sites.in:443", "campus-sites.in/", "localhost", "Campus-Sites.in", ".campus-sites.in", "campus-sites.in."]) {
      expect(names({ ...GOOD, SITE_FALLBACK_DOMAIN: bad }), bad).toEqual(["SITE_FALLBACK_DOMAIN"]);
    }
    expect(names({ ...GOOD, SITE_FALLBACK_DOMAIN: "learn.campus-sites.co.in" })).toEqual([]);
  });

  it("never echoes a secret's value", () => {
    const problems = productionSecretProblems({ ...GOOD, CRON_SECRET: "hunter2-hunter2" });
    expect(JSON.stringify(problems)).not.toContain("hunter2");
  });

  it("applies only to a production server", () => {
    expect(isProductionServer({ NODE_ENV: "production" })).toBe(true);
    expect(isProductionServer({ NODE_ENV: "development" })).toBe(false);
    expect(isProductionServer({ NODE_ENV: "test" })).toBe(false);
  });
});
