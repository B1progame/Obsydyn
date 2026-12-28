// Firebase Authentication, used only to prove who someone is. Loaded on demand, never in the demo,
// and only when the site owner put a Firebase config into the server. Nothing else of Firebase is used.
export interface FirebaseConfig { apiKey: string; authDomain: string; projectId: string; appId: string; providers: string[] }
export type FireProvider = "google" | "microsoft" | "github";

async function setup(config: FirebaseConfig) {
  const [{ initializeApp, getApps }, sdk] = await Promise.all([import("firebase/app"), import("firebase/auth")]);
  const app = getApps()[0] ?? initializeApp(config);
  const auth = sdk.getAuth(app);
  // only the ID token is needed; the session that matters is our own cookie
  await sdk.setPersistence(auth, sdk.inMemoryPersistence);
  return { sdk, auth };
}

/** A mail address the provider has not confirmed gets a confirmation mail from Firebase first. */
async function token(sdk: typeof import("firebase/auth"), user: import("firebase/auth").User): Promise<string> {
  if (!user.emailVerified) {
    await sdk.sendEmailVerification(user);
    throw Object.assign(new Error("unverified"), { code: "auth/verify-first" });
  }
  return user.getIdToken(true);
}

export async function popup(config: FirebaseConfig, which: FireProvider): Promise<string> {
  const { sdk, auth } = await setup(config);
  const provider = which === "google" ? new sdk.GoogleAuthProvider() : which === "github" ? new sdk.GithubAuthProvider() : new sdk.OAuthProvider("microsoft.com");
  if (which === "github") provider.addScope("user:email");
  return token(sdk, (await sdk.signInWithPopup(auth, provider)).user);
}

const MAIL = "obsydyn-mail";
export async function sendLink(config: FirebaseConfig, email: string, intent: "login" | "link") {
  const { sdk, auth } = await setup(config);
  await sdk.sendSignInLinkToEmail(auth, email, { url: `${location.origin}/?fb=${intent}`, handleCodeInApp: true });
  localStorage.setItem(MAIL, email);
}
export const forgetMail = () => localStorage.removeItem(MAIL);
export const rememberedMail = () => localStorage.getItem(MAIL) ?? "";

/** The server redeems the code itself; the browser only checks that this really is a sign-in link. */
export async function finishLink(config: FirebaseConfig, email: string, href: string): Promise<{ email: string; oobCode: string }> {
  const { sdk, auth } = await setup(config);
  if (!sdk.isSignInWithEmailLink(auth, href)) throw Object.assign(new Error("bad link"), { code: "auth/invalid-action-code" });
  return { email, oobCode: new URL(href).searchParams.get("oobCode") ?? "" };
}

/** Firebase error codes, mapped to the few messages people need. */
export function fireError(e: unknown): string {
  const code = String((e as { code?: string })?.code ?? "");
  if (/popup-closed|cancelled-popup|user-cancelled/.test(code)) return "cancelled";
  if (/popup-blocked/.test(code)) return "popup_blocked";
  if (/verify-first/.test(code)) return "verify_first";
  if (/quota-exceeded|too-many-requests/.test(code)) return "mail_limit";
  if (/operation-not-allowed/.test(code)) return "provider_off";
  if (/unauthorized-domain/.test(code)) return "domain";
  if (/account-exists/.test(code)) return "other_method";
  if (/invalid-action-code|expired-action-code|invalid-email/.test(code)) return "link_invalid";
  return "provider_error";
}
