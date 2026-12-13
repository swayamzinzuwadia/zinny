/** Cookies the sign-in screens use besides the session cookie (all httpOnly). */

/** A phone sign-in in progress: "<university>.<challenge>.<secret>". */
export const PHONE_COOKIE = "zinny_phone_signin";

/** The institute this device last signed in to (a slug), so /login can offer its phone tab. */
export const UNI_COOKIE = "zinny_uni";

/**
 * Demo mode only (ZINNY_DEMO=1): the last texted code, so a demo site with no SMS provider
 * can show it on screen. Never set otherwise (see demoCodesShown).
 */
export const DEMO_CODE_COOKIE = "zinny_demo_code";

/**
 * Codes and links that would go by email or SMS are shown on screen only on a demo
 * deployment (ZINNY_DEMO=1), which has no email or SMS provider. Never in development
 * or a live space, whatever else is set.
 */
export function demoCodesShown(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.ZINNY_DEMO === "1";
}
