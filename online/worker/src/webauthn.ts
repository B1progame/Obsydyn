import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { b64url, fromB64url } from "./util";

/** Thin wrapper so the handlers can be tested with a fake. */
export interface WebAuthnApi {
  registrationOptions(a: { rpID: string; rpName: string; userId: string; username: string }): Promise<{ options: unknown; challenge: string }>;
  verifyRegistration(a: { response: any; challenge: string; origins: string[]; rpID: string }): Promise<{ credentialId: string; publicKey: string; counter: number; transports: string } | null>;
  authenticationOptions(a: { rpID: string }): Promise<{ options: unknown; challenge: string }>;
  verifyAuthentication(a: {
    response: any; challenge: string; origins: string[]; rpID: string;
    credential: { id: string; publicKey: string; counter: number; transports: string };
  }): Promise<{ counter: number } | null>;
}

export const realWebAuthn: WebAuthnApi = {
  async registrationOptions({ rpID, rpName, userId, username }) {
    const options = await generateRegistrationOptions({
      rpName, rpID, userName: username, userID: new TextEncoder().encode(userId) as Uint8Array<ArrayBuffer>,
      attestationType: "none",
      authenticatorSelection: { residentKey: "required", userVerification: "preferred" },
    });
    return { options, challenge: options.challenge };
  },
  async verifyRegistration({ response, challenge, origins, rpID }) {
    // the library throws for a bad answer (wrong origin, old counter): that is a refusal, not a server fault
    const v = await verifyRegistrationResponse({ response, expectedChallenge: challenge, expectedOrigin: origins, expectedRPID: rpID }).catch(() => null);
    if (!v?.verified) return null;
    const c = v.registrationInfo.credential;
    return {
      credentialId: c.id,
      publicKey: b64url(c.publicKey),
      counter: c.counter,
      transports: (c.transports ?? []).join(","),
    };
  },
  async authenticationOptions({ rpID }) {
    const options = await generateAuthenticationOptions({ rpID, userVerification: "preferred" });
    return { options, challenge: options.challenge };
  },
  async verifyAuthentication({ response, challenge, origins, rpID, credential }) {
    const v = await verifyAuthenticationResponse({
      response, expectedChallenge: challenge, expectedOrigin: origins, expectedRPID: rpID,
      credential: {
        id: credential.id,
        publicKey: fromB64url(credential.publicKey) as Uint8Array<ArrayBuffer>,
        counter: credential.counter,
        transports: credential.transports ? (credential.transports.split(",") as any) : undefined,
      },
    }).catch(() => null);
    if (!v?.verified) return null;
    return { counter: v.authenticationInfo.newCounter };
  },
};
