import { SpinalNode } from "spinal-env-viewer-graph-service";
import { AUTH_ADMIN_NAME } from "../constant";
import { getPasswordPolicyError } from "../routes/authUser/passwordPolicy";
import * as fs from "fs";
import * as path from "path";

const bcrypt = require("bcrypt");

export const AUTH_ADMIN_INITIAL_PASSWORD_FILE = path.resolve(__dirname, "../../.auth-admin-initial-password");

export function prepareAuthAdminPassword(user: SpinalNode<any>, password: unknown): string {
	if (user.info.userName?.get() !== AUTH_ADMIN_NAME) {
		throw new Error("AUTH_ADMIN_NOT_FOUND");
	}
	if (typeof password !== "string") throw new Error("PASSWORD_INVALID_FORMAT");

	const policyError = getPasswordPolicyError(password, AUTH_ADMIN_NAME);
	if (policyError) throw new Error(policyError);

	return password;
}

export function writeInitialAuthAdminPassword(password: string, filePath = AUTH_ADMIN_INITIAL_PASSWORD_FILE): void {
	fs.writeFileSync(filePath, JSON.stringify({ userName: AUTH_ADMIN_NAME, password }), { mode: 0o600 });
	fs.chmodSync(filePath, 0o600);
}

export function removeInitialAuthAdminPassword(filePath = AUTH_ADMIN_INITIAL_PASSWORD_FILE): void {
	fs.rmSync(filePath, { force: true });
}

export async function applyAuthAdminPassword(
	user: SpinalNode<any>,
	password: unknown,
	afterPasswordChange: (value: string) => void = () => removeInitialAuthAdminPassword()
): Promise<void> {
	const validatedPassword = prepareAuthAdminPassword(user, password);
	const passwordHash = await bcrypt.hash(validatedPassword, 10);
	user.info.password.set(passwordHash);

	for (const [key, value] of [["failedLoginAttempts", 0], ["lockedUntil", 0]] as const) {
		if (user.info[key]?.set) user.info[key].set(value);
		else user.info.add_attr(key, value);
	}

	afterPasswordChange(validatedPassword);
}
