import { randomBytes, randomInt } from "crypto";

const CLIENT_ID_BYTES = 18;
const CLIENT_SECRET_BYTES = 32;
const PASSWORD_LENGTH = 20;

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
