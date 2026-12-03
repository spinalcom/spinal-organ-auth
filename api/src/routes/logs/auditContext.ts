import { AsyncLocalStorage } from "async_hooks";
import * as express from "express";

export interface IAuditActor {
	id: string;
	name: string;
	type: "user" | "administrator" | "application" | "platform";
}

interface IAuditRequestContext {
	actor?: IAuditActor;
}

interface IPlatformAuditNode {
	getId?: () => { get?: () => unknown };
	getName?: () => { get?: () => unknown };
}

const auditContext = new AsyncLocalStorage<IAuditRequestContext>();

export function auditContextMiddleware(_request: express.Request, _response: express.Response, next: express.NextFunction): void {
	auditContext.run({}, next);
}

export function setAuditActorFromToken(decodedToken: unknown, tokenInfo: unknown, isPlatformToken = false): void {
	const decoded = asRecord(decodedToken);
	const token = asRecord(tokenInfo);
	const userInfo = asRecord(decoded.userInfo);
	if (isPlatformToken) {
		const platformNode = tokenInfo as IPlatformAuditNode | undefined;
		const platformId = getString(decoded.platformId) || getString(platformNode?.getId?.()?.get?.());
		if (platformId) {
			const platformName = getString(decoded.platformName) || getString(platformNode?.getName?.()?.get?.());
			setAuditActor({ id: platformId, name: platformName || `Platform ${platformId}`, type: "platform" });
		}
		return;
	}

	const userId = getString(decoded.userId) || getString(token.userId);

	if (userId) {
		const name = getString(decoded.userName) || getString(userInfo.userName) || `User ${userId}`;
		const type = decoded.isAuthAdmin === true || name === "authAdmin" ? "administrator" : "user";
		setAuditActor({ id: userId, name, type });
		return;
	}

	const applicationId = getString(decoded.applicationId) || getString(token.applicationId);
	if (applicationId) {
		const name = getString(decoded.applicationName) || `Application ${applicationId}`;
		setAuditActor({ id: applicationId, name, type: "application" });
	}
}

export function getAuditActor(): IAuditActor | undefined {
	return auditContext.getStore()?.actor;
}

function setAuditActor(actor: IAuditActor): void {
	const context = auditContext.getStore();
	if (context) context.actor = actor;
}

function asRecord(value: unknown): Record<string, unknown> {
	return typeof value === "object" && value !== null ? value as Record<string, unknown> : {};
}

function getString(value: unknown): string | undefined {
	return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
