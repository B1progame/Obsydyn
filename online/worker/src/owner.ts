// The owner named in the ADMIN_EMAILS secret. Only an address that Google or the e-mail link proved counts:
// the e-mail claims of Microsoft, GitHub and Discord are not safe enough to hand out the admin role.
import { Env } from "./env";

const TRUSTED = ["google.com", "emailLink"];

export function isOwnerEmail(env: Env, email: string, via: string): boolean {
  if (!TRUSTED.includes(via) || !email) return false;
  return (env.ADMIN_EMAILS ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean).includes(email.toLowerCase());
}

/** An existing account that carries the owner's verified address becomes admin and is let in. */
export async function claimOwner(env: Env, userId: string): Promise<void> {
  if (!env.ADMIN_EMAILS) return;
  const ids = await env.DB.prepare("SELECT email, via FROM identities WHERE user_id = ? AND provider = 'firebase'").bind(userId).all<{ email: string; via: string }>();
  if (ids.results.some((i) => isOwnerEmail(env, i.email, i.via))) {
    await env.DB.prepare("UPDATE users SET is_admin = 1, status = 'approved' WHERE id = ? AND (is_admin = 0 OR status != 'approved') AND blocked = 0").bind(userId).run();
  }
}
