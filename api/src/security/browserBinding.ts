import { createHash, randomBytes, timingSafeEqual } from "crypto";
import * as jwt from "jsonwebtoken";

/**
 * A token opened by a browser is bound to it: the browser keeps a random secret in an HttpOnly
 * cookie next to the session cookie, and the token carries the SHA-256 of that secret in this
 * claim. The token alone, copied out of the browser or read in a log, is then refused.
 */
export const BROWSER_BINDING_CLAIM = "bnd";

const BINDING_HASH_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function browserBindingCookieName(cookieName: string): string {
	return `${cookieName}_bnd`;
}

export function hashBrowserBinding(secret: string): string {
	return createHash("sha256").update(secret).digest("base64url");
}

export function createBrowserBinding(): { secret: string; hash: string } {
	const secret = randomBytes(32).toString("base64url");
	return { secret, hash: hashBrowserBinding(secret) };
}

export function isBrowserBindingHash(value: unknown): value is string {
	return typeof value === "string" && BINDING_HASH_PATTERN.test(value);
}

/** the claim of a token whose signature is checked elsewhere; undefined for a token bound to nothing */
export function getTokenBrowserBinding(token: string | undefined): string | undefined {
	if (!token) return undefined;
	const payload = jwt.decode(token);
	const binding = payload && typeof payload === "object" ? (payload as any)[BROWSER_BINDING_CLAIM] : undefined;
	return typeof binding === "string" ? binding : undefined;
}

/** the secret, among those the browser sent, that the binding of the token was made from */
export function findBrowserBindingSecret(binding: string, secrets: string[]): string | undefined {
	const expected = Buffer.from(binding);
	return secrets.find((secret) => {
		const actual = Buffer.from(hashBrowserBinding(secret));
		return actual.length === expected.length && timingSafeEqual(actual, expected);
	});
}
