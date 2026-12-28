export interface Env {
  DB: D1Database;
  HUB: DurableObjectNamespace;
  ASSETS?: Fetcher;
  RP_ID: string;
  RP_NAME: string;
  ORIGINS: string;
  RETENTION_DAYS?: string;
  BOOTSTRAP_INVITE?: string;
  TURN_KEY_ID?: string;
  TURN_API_TOKEN?: string;
  /** own monthly cap for the relay in GB: default 200, at most 900, 0 switches it off (see relay.ts) */
  RELAY_GB_LIMIT?: string;
  RELAY_DAY_GB?: string;
  RELAY_PERSON_DAY_GB?: string;
  // Firebase Authentication web config (public values); the extra sign-in buttons appear only when all four are set
  FIREBASE_API_KEY?: string;
  FIREBASE_AUTH_DOMAIN?: string;
  FIREBASE_PROJECT_ID?: string;
  FIREBASE_APP_ID?: string;
  /** which sign-ins are switched on in the Firebase project, e.g. "google,email" */
  FIREBASE_PROVIDERS?: string;
  /** secret: comma separated addresses of the owner, honoured only when Google or the e-mail link proved them */
  ADMIN_EMAILS?: string;
  /** secret: the P-256 private key (JWK) that signs Web Push wake-ups; without it there is no push */
  VAPID_PRIVATE_JWK?: string;
  /** the name the owner gave this server, shown to the desktop app */
  SERVER_NAME?: string;
  // optional Discord sign-in
  DISCORD_CLIENT_ID?: string;
  DISCORD_CLIENT_SECRET?: string;
}

export interface Session {
  userId: string;
  deviceId: string;
  isAdmin: boolean;
  /** this device may read and write */
  approved: boolean;
  /** the owner let this person in */
  admitted: boolean;
  method: string;
  tokenHash: string; blocked: boolean;
}

export class HttpError extends Error {
  constructor(public status: number, public code: string, message?: string) {
    super(message ?? code);
  }
}
