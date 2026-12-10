import { randomBytes, randomInt } from "crypto";

const CLIENT_ID_BYTES = 18;
const CLIENT_SECRET_BYTES = 32;
const PASSWORD_LENGTH = 20;
const UNIQUE_CODE_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

export const MIN_UNIQUE_CODE_LENGTH = 8;
export const DEFAULT_UNIQUE_CODE_LENGTH = 32;
export const MAX_UNIQUE_CODE_LENGTH = 128;
export const DEFAULT_UNIQUE_CODE_TTL_MINUTES = 10;
export const MAX_UNIQUE_CODE_TTL_MINUTES = 15;

function shuffle(value: string[]): string {
	for (let index = value.length - 1; index > 0; index--) {
		const target = randomInt(index + 1);
		[value[index], value[target]] = [value[target], value[index]];
	}
	return value.join("");
}

export function generateClientId(): string {
	return randomBytes(CLIENT_ID_BYTES).toString("base64url");
}

export function generateClientSecret(): string {
	return randomBytes(CLIENT_SECRET_BYTES).toString("base64url");
}

export function getUniqueCodeLength(value = process.env.UNIQUE_CODE_LENGTH): number {
	if (typeof value !== "string" || !/^\d+$/.test(value.trim())) return DEFAULT_UNIQUE_CODE_LENGTH;
	const length = Number(value);
	if (!Number.isSafeInteger(length) || length < MIN_UNIQUE_CODE_LENGTH) return DEFAULT_UNIQUE_CODE_LENGTH;
	return Math.min(length, MAX_UNIQUE_CODE_LENGTH);
}

export function generateUniqueCode(length = getUniqueCodeLength()): string {
	const safeLength = Number.isSafeInteger(length) && length >= MIN_UNIQUE_CODE_LENGTH ? Math.min(length, MAX_UNIQUE_CODE_LENGTH) : DEFAULT_UNIQUE_CODE_LENGTH;
	const bytes = randomBytes(safeLength);
	let code = "";
	for (const byte of bytes) code += UNIQUE_CODE_ALPHABET[byte & 63];
	return code;
}

export function getUniqueCodeTtlMs(value = process.env.UNIQUE_CODE_TTL_MINUTES): number {
	if (typeof value !== "string" || !/^\d+$/.test(value.trim())) return DEFAULT_UNIQUE_CODE_TTL_MINUTES * 60_000;
	const minutes = Number(value);
	if (!Number.isSafeInteger(minutes) || minutes <= 0) return DEFAULT_UNIQUE_CODE_TTL_MINUTES * 60_000;
	return Math.min(minutes, MAX_UNIQUE_CODE_TTL_MINUTES) * 60_000;
}

export function generateInitialPassword(): string {
	const lower = "abcdefghijkmnopqrstuvwxyz";
	const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
	const digits = "23456789";
	const symbols = "!@#$%&*+-=?";
	const all = lower + upper + digits + symbols;
	const password = [
		lower[randomInt(lower.length)],
		upper[randomInt(upper.length)],
		digits[randomInt(digits.length)],
		symbols[randomInt(symbols.length)],
	];

	while (password.length < PASSWORD_LENGTH) password.push(all[randomInt(all.length)]);
	return shuffle(password);
}
