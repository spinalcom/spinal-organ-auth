import { SpinalNode } from "spinal-env-viewer-graph-service";
import { AUTH_ADMIN_NAME } from "../constant";
import { getPasswordPolicyError } from "../routes/authUser/passwordPolicy";

const bcrypt = require("bcrypt");
const { setEnvValue } = require("../../writeToenvFile");

export function prepareAuthAdminPassword(user: SpinalNode<any>, password: unknown): string {
	if (user.info.userName?.get() !== AUTH_ADMIN_NAME) {
		throw new Error("AUTH_ADMIN_NOT_FOUND");
	}
	if (typeof password !== "string") throw new Error("PASSWORD_INVALID_FORMAT");

	const policyError = getPasswordPolicyError(password, AUTH_ADMIN_NAME);
	if (policyError) throw new Error(policyError);

	return password;
}

export function persistAuthAdminPassword(password: string): void {
	setEnvValue("AUTH_ADMIN_PASSWORD", password);
	process.env.AUTH_ADMIN_PASSWORD = password;
}

export async function applyAuthAdminPassword(
	user: SpinalNode<any>,
	password: unknown,
	persistPassword: (value: string) => void = persistAuthAdminPassword
): Promise<void> {
	const validatedPassword = prepareAuthAdminPassword(user, password);
	const passwordHash = await bcrypt.hash(validatedPassword, 10);
	persistPassword(validatedPassword);
	user.info.password.set(passwordHash);

	for (const [key, value] of [["failedLoginAttempts", 0], ["lockedUntil", 0]] as const) {
		if (user.info[key]?.set) user.info[key].set(value);
		else user.info.add_attr(key, value);
	}
}
