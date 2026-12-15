import * as express from "express";

const COOKIE_NAME_PATTERN = /^[A-Za-z0-9_-]+$/;

export const AUTH_COOKIE_NAME = process.env.AUTH_COOKIE_NAME?.trim() || "auth_token";

if (!COOKIE_NAME_PATTERN.test(AUTH_COOKIE_NAME)) {
	throw new Error("INVALID_AUTH_COOKIE_NAME");
}

type SupportedSameSite = "lax" | "strict" | "none";

function getBoolean(value: string | undefined, fallback: boolean): boolean {
	if (!value) return fallback;
	return value.toLowerCase() === "true";
}

function getSameSite(value: string | undefined): SupportedSameSite {
	const normalizedValue = value?.toLowerCase();
	if (normalizedValue === "strict" || normalizedValue === "none") return normalizedValue;
	return "lax";
}

export function getAuthCookieOptions(expirationInSeconds?: number): express.CookieOptions {
	const secure = getBoolean(process.env.AUTH_COOKIE_SECURE, process.env.SERVER_PROTOCOL === "https");
	const sameSite = getSameSite(process.env.AUTH_COOKIE_SAME_SITE);

	if (sameSite === "none" && !secure) {
		throw new Error("AUTH_COOKIE_SAME_SITE_NONE_REQUIRES_SECURE");
	}

	const expirationInMilliseconds = expirationInSeconds && expirationInSeconds > 10_000_000_000 ? expirationInSeconds : expirationInSeconds && expirationInSeconds * 1000;
	const maxAge = expirationInMilliseconds ? Math.max(0, expirationInMilliseconds - Date.now()) : undefined;
	return {
		httpOnly: true,
		secure,
		sameSite,
		path: "/",
		...(process.env.AUTH_COOKIE_DOMAIN ? { domain: process.env.AUTH_COOKIE_DOMAIN } : {}),
		...(maxAge !== undefined && { maxAge }),
	};
}

/** with AUTH_COOKIE_DOMAIN, the cookie left without domain by a former setting is removed */
function clearHostOnlyAuthCookie(response: express.Response, cookieName: string): void {
	const { maxAge, domain, ...options } = getAuthCookieOptions();
	if (domain) response.clearCookie(cookieName, options);
}

export function setAuthCookie(response: express.Response, token: string, expirationInSeconds?: number, cookieName = AUTH_COOKIE_NAME): void {
	if (!COOKIE_NAME_PATTERN.test(cookieName)) throw new Error("INVALID_AUTH_COOKIE_NAME");
	clearHostOnlyAuthCookie(response, cookieName);
	response.cookie(cookieName, token, getAuthCookieOptions(expirationInSeconds));
}

export function clearAuthCookie(response: express.Response, cookieName = AUTH_COOKIE_NAME): void {
	const { maxAge, ...options } = getAuthCookieOptions();
	response.clearCookie(cookieName, options);
	clearHostOnlyAuthCookie(response, cookieName);
}

/**
 * The newest value of the cookie. After a change of AUTH_COOKIE_DOMAIN the browser keeps both
 * cookies and sends the former one (without domain) first: it must not hide the current one.
 */
export function getAuthCookie(cookieHeader?: string, cookieName = AUTH_COOKIE_NAME): string | undefined {
	if (!cookieHeader) return undefined;
	let value: string | undefined;
	for (const entry of cookieHeader.split(";")) {
		const index = entry.indexOf("=");
		if (index === -1 || entry.slice(0, index).trim() !== cookieName) continue;
		try {
			value = decodeURIComponent(entry.slice(index + 1).trim());
		} catch (_error) {
			// a malformed value is ignored
		}
	}
	return value;
}
