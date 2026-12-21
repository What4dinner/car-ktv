// Spotify 登录：Authorization Code + PKCE，不需要 Client Secret
import { store } from "./store.js";

export class AuthError extends Error {}
export const b64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const random = n => b64url(crypto.getRandomValues(new Uint8Array(n)));
export const challengeOf = async verifier => b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
export const isClientId = s => /^[0-9a-f]{32}$/i.test(s || "");
export const redirectUri = () => location.origin + location.pathname.replace(/index\.html$/, "");

export const authorizeUrl = ({ clientId, redirectUri, challenge, state }) =>
  "https://accounts.spotify.com/authorize?" + new URLSearchParams({
    client_id: clientId, response_type: "code", redirect_uri: redirectUri, state,
    scope: "user-read-currently-playing", code_challenge_method: "S256", code_challenge: challenge
  });

async function tokenRequest(params) {
  const r = await fetch("https://accounts.spotify.com/api/token", { method: "POST", body: new URLSearchParams(params) });
  const j = await r.json().catch(() => ({}));
  if (r.status >= 400 && r.status < 500 && r.status !== 429) throw new AuthError(j.error_description || j.error || "HTTP " + r.status);
  if (!r.ok) throw new Error("HTTP " + r.status);
  store.set("access", j.access_token);
  store.set("expires", Date.now() + (j.expires_in - 60) * 1000);
  if (j.refresh_token) store.set("refresh", j.refresh_token);
  return j.access_token;
}

export async function redeem(code, clientId, verifier) {
  await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: redirectUri(), client_id: clientId, code_verifier: verifier });
  store.set("cid", clientId);
}
export async function accessToken() {
  if (store.get("access") && Date.now() < +store.get("expires")) return store.get("access");
  if (!store.get("refresh")) throw new AuthError("请重新登录");
  return tokenRequest({ grant_type: "refresh_token", refresh_token: store.get("refresh"), client_id: store.get("cid") || "" });
}
export const dropAccess = () => store.del("access");
export const signedIn = () => !!store.get("refresh");
export const signOut = () => store.del("access", "expires", "refresh");
