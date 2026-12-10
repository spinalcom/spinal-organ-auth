// Checks api/.env at startup: a missing or wrong value stops Auth with a message that names the
// variable, instead of a hub connection error or MISSING_TOKEN_SECRET on the first login.
// ENV_CHECK=warn turns the errors into warnings (emergency only).
import * as fs from "fs";

const COOKIE_NAME_PATTERN = /^[A-Za-z0-9_-]+$/;
const PLACEHOLDER = /^x+$|x{4,}|change-me/i;
const TTL_KEYS = [
	"BOS_ADMIN_TOKEN_TTL_MINUTES",
	"BOS_ADMIN_TOKEN_RENEWAL_GRACE_MINUTES",
	"CODE_TOKEN_TTL_MINUTES",
	"USER_TOKEN_TTL_MINUTES",
	"APPLICATION_TOKEN_TTL_MINUTES",
	"PASSWORD_CHANGE_TOKEN_TTL_MINUTES",
	"REFRESH_TOKEN_TTL_MINUTES",
	"AUTHORIZATION_CODE_TTL_MINUTES",
	"UNIQUE_CODE_LENGTH",
	"UNIQUE_CODE_TTL_MINUTES",
	"MAX_LOGIN_ATTEMPTS",
	"ACCOUNT_LOCK_DURATION_MINUTES",
	"PLATFORM_SECRET_MAX_ATTEMPTS",
	"PLATFORM_SECRET_LOCK_DURATION_MINUTES",
];

export interface EnvCheckResult {
	errors: string[];
	warnings: string[];
}

function isOrigin(value: string): boolean {
	try {
		const url = new URL(value);
		return ["http:", "https:"].includes(url.protocol) && url.origin === value;
	} catch {
		return false;
	}
}

export function checkAuthEnv(env: NodeJS.ProcessEnv = process.env): EnvCheckResult {
	const errors: string[] = [];
	const warnings: string[] = [];
	const value = (key: string) => String(env[key] ?? "").trim();

	for (const [key, role] of [
		["SPINAL_USER_ID", "SpinalHub account of Auth"],
		["SPINAL_PASSWORD", "password of SPINAL_USER_ID"],
		["SPINALHUB_IP", "SpinalHub host, without http://"],
		["TOKEN_SECRET", "signs the tokens: openssl rand -base64 48"],
	]) {
		if (!value(key)) errors.push(`${key} is missing (${role})`);
		else if (PLACEHOLDER.test(value(key))) errors.push(`${key} is still the template value`);
	}
	if (/^https?:\/\//i.test(value("SPINALHUB_IP"))) errors.push(`SPINALHUB_IP must be a host only, without http:// (${value("SPINALHUB_IP")})`);
	for (const key of ["SPINALHUB_PORT", "REQUESTS_PORT"]) {
		if (!value(key)) errors.push(`${key} is missing`);
		else if (!/^\d+$/.test(value(key))) errors.push(`${key} is not a number: ${value(key)}`);
	}
	if (value("TOKEN_SECRET") && value("TOKEN_SECRET").length < 16) warnings.push("TOKEN_SECRET is short: use openssl rand -base64 48");

	for (const key of TTL_KEYS) {
		if (value(key) && !/^\d+$/.test(value(key))) errors.push(`${key} must be a positive integer: ${value(key)}`);
	}

	if (value("SERVER_PROTOCOL") === "https") {
		for (const key of ["SSL_CERT_PATH", "SSL_KEY_PATH"]) {
			if (!value(key)) errors.push(`${key} is required with SERVER_PROTOCOL=https`);
			else if (!fs.existsSync(value(key))) errors.push(`${key}: file not found (${value(key)})`);
		}
	} else if (value("SERVER_PROTOCOL") && value("SERVER_PROTOCOL") !== "http") {
		errors.push(`SERVER_PROTOCOL must be http or https: ${value("SERVER_PROTOCOL")}`);
	}

	const cookieName = value("AUTH_COOKIE_NAME");
	if (cookieName && !COOKIE_NAME_PATTERN.test(cookieName)) errors.push(`AUTH_COOKIE_NAME may only contain letters, digits, _ and -: ${cookieName}`);
	const sameSite = value("AUTH_COOKIE_SAME_SITE").toLowerCase();
	if (sameSite && !["lax", "strict", "none"].includes(sameSite)) errors.push(`AUTH_COOKIE_SAME_SITE must be lax, strict or none: ${sameSite}`);
	if (value("AUTH_COOKIE_DOMAIN")) warnings.push("AUTH_COOKIE_DOMAIN is set: the Auth admin token goes to every subdomain of it");

	for (const origin of value("CORS_ORIGINS").split(",").map((item) => item.trim()).filter(Boolean)) {
		if (!isOrigin(origin)) errors.push(`CORS_ORIGINS: ${origin} is not an origin (scheme://host[:port], no path, no trailing slash)`);
	}
	if (value("NODE_TLS_REJECT_UNAUTHORIZED") === "0") warnings.push("NODE_TLS_REJECT_UNAUTHORIZED=0: TLS certificates are not checked");

	return { errors, warnings };
}

export function assertAuthEnv(env: NodeJS.ProcessEnv = process.env): void {
	const { errors, warnings } = checkAuthEnv(env);
	const downgrade = String(env.ENV_CHECK || "").trim().toLowerCase() === "warn";
	for (const warning of [...warnings, ...(downgrade ? errors : [])]) console.warn(`[.env] warning: ${warning}`);
	if (errors.length && !downgrade) {
		console.error(`[.env] Auth cannot start:\n${errors.map((error) => `  - ${error}`).join("\n")}`);
		console.error("[.env] fix api/.env (npm run setup:env in api/ completes it), or set ENV_CHECK=warn to start anyway.");
		process.exit(1);
	}
}
