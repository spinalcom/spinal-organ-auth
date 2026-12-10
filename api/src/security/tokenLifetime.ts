export const DEFAULT_CODE_TOKEN_TTL_MINUTES = 10;
export const MAX_CODE_TOKEN_TTL_MINUTES = 15;
export const DEFAULT_USER_TOKEN_TTL_MINUTES = 24 * 60;
export const MAX_USER_TOKEN_TTL_MINUTES = 24 * 60;
export const DEFAULT_APPLICATION_TOKEN_TTL_MINUTES = 24 * 60;
export const MAX_APPLICATION_TOKEN_TTL_MINUTES = 24 * 60;
export const DEFAULT_BOS_ADMIN_TOKEN_TTL_MINUTES = 24 * 60;
export const DEFAULT_BOS_ADMIN_TOKEN_RENEWAL_GRACE_MINUTES = 10;
export const MAX_BOS_ADMIN_TOKEN_RENEWAL_GRACE_MINUTES = 15;
export const DEFAULT_PASSWORD_CHANGE_TOKEN_TTL_MINUTES = 15;
export const MAX_PASSWORD_CHANGE_TOKEN_TTL_MINUTES = 15;
/** @deprecated Use DEFAULT_PASSWORD_CHANGE_TOKEN_TTL_MINUTES. */
export const PASSWORD_CHANGE_TOKEN_TTL_MINUTES = DEFAULT_PASSWORD_CHANGE_TOKEN_TTL_MINUTES;
export const DEFAULT_REFRESH_TOKEN_TTL_MINUTES = 7 * 24 * 60;
export const MAX_REFRESH_TOKEN_TTL_MINUTES = 30 * 24 * 60;
export const DEFAULT_AUTHORIZATION_CODE_TTL_MINUTES = 5;
export const MAX_AUTHORIZATION_CODE_TTL_MINUTES = 10;

type TokenMetadata = {
	actor?: string;
	userId?: string;
	applicationId?: string;
	createdToken?: number;
	expieredToken?: number;
	mustChangePassword?: boolean;
};

function getTokenTtlMinutes(value: string | undefined, defaultValue: number, maximumValue: number): number {
	if (value === undefined || value.trim() === "") return defaultValue;

	const parsed = Number(value);
	if (!Number.isSafeInteger(parsed) || parsed <= 0) return defaultValue;

	return Math.min(parsed, maximumValue);
}

function getUnboundedTokenTtlMinutes(value: string | undefined, defaultValue: number): number {
	if (value === undefined || value.trim() === "") return defaultValue;

	const parsed = Number(value);
	return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : defaultValue;
}

export function getCodeTokenTtlSeconds(value = process.env.CODE_TOKEN_TTL_MINUTES): number {
	return getTokenTtlMinutes(value, DEFAULT_CODE_TOKEN_TTL_MINUTES, MAX_CODE_TOKEN_TTL_MINUTES) * 60;
}

export function getUserTokenTtlSeconds(value = process.env.USER_TOKEN_TTL_MINUTES): number {
	return getTokenTtlMinutes(value, DEFAULT_USER_TOKEN_TTL_MINUTES, MAX_USER_TOKEN_TTL_MINUTES) * 60;
}

export function getApplicationTokenTtlSeconds(value = process.env.APPLICATION_TOKEN_TTL_MINUTES): number {
	return getTokenTtlMinutes(value, DEFAULT_APPLICATION_TOKEN_TTL_MINUTES, MAX_APPLICATION_TOKEN_TTL_MINUTES) * 60;
}

export function getBosAdminTokenTtlSeconds(value = process.env.BOS_ADMIN_TOKEN_TTL_MINUTES): number {
	return getUnboundedTokenTtlMinutes(value, DEFAULT_BOS_ADMIN_TOKEN_TTL_MINUTES) * 60;
}

export function getBosAdminTokenRenewalGraceSeconds(value = process.env.BOS_ADMIN_TOKEN_RENEWAL_GRACE_MINUTES): number {
	return getTokenTtlMinutes(value, DEFAULT_BOS_ADMIN_TOKEN_RENEWAL_GRACE_MINUTES, MAX_BOS_ADMIN_TOKEN_RENEWAL_GRACE_MINUTES) * 60;
}

export function getPasswordChangeTokenTtlSeconds(value = process.env.PASSWORD_CHANGE_TOKEN_TTL_MINUTES): number {
	return getTokenTtlMinutes(value, DEFAULT_PASSWORD_CHANGE_TOKEN_TTL_MINUTES, MAX_PASSWORD_CHANGE_TOKEN_TTL_MINUTES) * 60;
}

export function getRefreshTokenTtlSeconds(value = process.env.REFRESH_TOKEN_TTL_MINUTES): number {
	return getTokenTtlMinutes(value, DEFAULT_REFRESH_TOKEN_TTL_MINUTES, MAX_REFRESH_TOKEN_TTL_MINUTES) * 60;
}

export function getAuthorizationCodeTtlSeconds(value = process.env.AUTHORIZATION_CODE_TTL_MINUTES): number {
	return getTokenTtlMinutes(value, DEFAULT_AUTHORIZATION_CODE_TTL_MINUTES, MAX_AUTHORIZATION_CODE_TTL_MINUTES) * 60;
}

export function isCodeToken(metadata: TokenMetadata, decoded: any): boolean {
	if (metadata?.actor === "code" || decoded?.actor === "code") return true;

	// Code tokens created by older releases did not persist the actor, but used
	// the code node id as both the user and application id.
	return Boolean(metadata?.userId && metadata?.applicationId);
}

export function hasValidCodeTokenLifetime(metadata: TokenMetadata, decoded: any, nowInSeconds = Math.floor(Date.now() / 1000)): boolean {
	if (!isCodeToken(metadata, decoded)) return true;
	return hasValidTokenLifetime(metadata, decoded, nowInSeconds);
}

function toSeconds(value: unknown): number {
	const numericValue = Number(value);
	if (!Number.isFinite(numericValue)) return Number.NaN;
	return numericValue > 10_000_000_000 ? numericValue / 1000 : numericValue;
}

function getActor(metadata: TokenMetadata, decoded: any): string | undefined {
	if (isCodeToken(metadata, decoded)) return "code";
	if (metadata?.actor || decoded?.actor) return metadata?.actor || decoded?.actor;
	if (metadata?.applicationId && !metadata?.userId) return "application";
	if (metadata?.userId && !metadata?.applicationId) return "user";
	return undefined;
}

export function getAccessTokenTtlSeconds(metadata: TokenMetadata, decoded?: any): number | undefined {
	if (metadata?.mustChangePassword || decoded?.mustChangePassword) return getPasswordChangeTokenTtlSeconds();

	switch (getActor(metadata, decoded)) {
		case "code":
			return getCodeTokenTtlSeconds();
		case "user":
			return getUserTokenTtlSeconds();
		case "application":
		case "app":
			return getApplicationTokenTtlSeconds();
		default:
			return undefined;
	}
}

export function hasValidTokenLifetime(metadata: TokenMetadata, decoded: any, nowInSeconds = Math.floor(Date.now() / 1000)): boolean {
	const allowedLifetime = getAccessTokenTtlSeconds(metadata, decoded);
	if (!allowedLifetime) return false;

	const issuedAt = toSeconds(decoded?.iat ?? metadata?.createdToken);
	const expiresAt = toSeconds(decoded?.exp ?? metadata?.expieredToken);

	if (!Number.isFinite(issuedAt) || !Number.isFinite(expiresAt)) return false;
	if (expiresAt <= issuedAt || expiresAt - issuedAt > allowedLifetime) return false;

	return nowInSeconds >= issuedAt && nowInSeconds - issuedAt <= allowedLifetime && expiresAt > nowInSeconds;
}

export function hasValidStoredLifetime(createdAt: unknown, expiresAt: unknown, allowedLifetimeSeconds: number, nowInMilliseconds = Date.now()): boolean {
	const issuedAt = Number(createdAt);
	const expiration = Number(expiresAt);
	if (!Number.isFinite(issuedAt) || !Number.isFinite(expiration)) return false;
	if (expiration <= issuedAt || expiration - issuedAt > allowedLifetimeSeconds * 1000) return false;

	return nowInMilliseconds >= issuedAt && nowInMilliseconds - issuedAt <= allowedLifetimeSeconds * 1000 && expiration > nowInMilliseconds;
}

export function hasValidBosAdminTokenLifetime(decoded: any, nowInSeconds = Math.floor(Date.now() / 1000)): boolean {
	const issuedAt = Number(decoded?.iat);
	const expiresAt = Number(decoded?.exp);
	const allowedLifetime = getBosAdminTokenTtlSeconds();

	if (!Number.isFinite(issuedAt) || !Number.isFinite(expiresAt)) return false;
	if (expiresAt <= issuedAt || expiresAt - issuedAt > allowedLifetime) return false;

	return nowInSeconds >= issuedAt && nowInSeconds - issuedAt <= allowedLifetime && expiresAt > nowInSeconds;
}

export function canRenewBosAdminToken(decoded: any, platformName: string, nowInSeconds = Math.floor(Date.now() / 1000)): boolean {
	const issuedAt = Number(decoded?.iat);
	const expiresAt = Number(decoded?.exp);
	const allowedLifetime = getBosAdminTokenTtlSeconds();
	const renewalGrace = getBosAdminTokenRenewalGraceSeconds();

	if (decoded?.actor !== "platform" || decoded?.platformName !== platformName) return false;
	if (!Number.isFinite(issuedAt) || !Number.isFinite(expiresAt)) return false;
	if (expiresAt <= issuedAt || expiresAt - issuedAt > allowedLifetime) return false;

	return nowInSeconds >= issuedAt && nowInSeconds <= expiresAt + renewalGrace;
}
