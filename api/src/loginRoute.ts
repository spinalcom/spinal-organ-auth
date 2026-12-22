import * as express from "express";
import { HttpStatusCode } from "./utilities/http-status-code";
import { PlatformService } from "./routes/platform/platformServices";
import { CONNECTION_METHODS } from "./constant";
import { IPlatform } from "./routes/platform/platform.model";
import loginService from "./routes/loginServer/loginServerService";
import * as path from "path";
import { UserService } from "./routes/authUser/userService";
import { sendResponseToClientUrl } from "./utilities/formatResponseHtml";
import { URLSearchParams } from "url";
import { createBrowserBinding } from "./security/browserBinding";

export async function redirectToLoginPage(req: express.Request, res: express.Response) {
	try {
		const platformInstance = PlatformService.getInstance();
		const client_id = req.params?.plateformClientId as string;
		if (!client_id) throw { status: HttpStatusCode.BAD_REQUEST, message: "invalid clientId" };
		const session = (req as any).session;
		const requestedClientUrl = normalizeClientUrl(req.query.clientUrl);
		const clientUrl = requestedClientUrl || session?.loginClientUrl || "";
		if (!clientUrl) throw { status: HttpStatusCode.BAD_REQUEST, message: "invalid clientUrl" };
		normalizeClientUrl(clientUrl);
		session.loginClientUrl = clientUrl;

		const platform = await platformInstance.getPlateformByClientId(client_id);
		if (!platform) throw { status: HttpStatusCode.BAD_REQUEST, message: "invalid clientId" };

		const servers = await platformInstance.getLoginServerFromPlatform(platform);

		const serversFormatted = servers.map((el) => ({
			id: el.getId().get(),
			name: el.getName().get(),
			type: el.getType().get(),
			authentication_method: el.info.authentication_method.get(),
		}));

		const myRelativePath = path.resolve(__dirname, "../authorizationPage", "index.ejs");

		res.render(myRelativePath, { servers: JSON.stringify(serversFormatted) });
	} catch (error) {
		const status = error.status || HttpStatusCode.INTERNAL_SERVER_ERROR;
		res.status(status).send({
			status,
			message: error.message,
		});
	}
}

export async function LogWithServer(req: express.Request, res: express.Response) {
	const { platformId, serverId } = req.params as Record<string, string>;
	let [server] = await loginService.getLoginServer(serverId);

	try {
		if (!server) throw { status: HttpStatusCode.BAD_REQUEST, message: "invalid server id" };
		server = loginService.formatServerNode(server);

		const auth_mode = server.authentication_method;

		switch (auth_mode) {
			case CONNECTION_METHODS.local:
				loginWithLocal(req, res);
				break;
			case CONNECTION_METHODS.oauth2:
				return res.redirect(`/oauth/login?platformId=${platformId}&serverId=${serverId}`);

			case CONNECTION_METHODS.saml:
				const query = `platformId=${encodeURIComponent(platformId)}&serverId=${encodeURIComponent(serverId)}`;
				return res.redirect(`/saml/login?${query}`);

			case CONNECTION_METHODS["openid connect"]:
				const _query = `platformId=${encodeURIComponent(platformId)}&serverId=${encodeURIComponent(serverId)}`;
				return res.redirect(`/openid/login?${_query}`);
		}
	} catch (error) {
		const status = error.status || HttpStatusCode.INTERNAL_SERVER_ERROR;
		res.status(status).send({
			status,
			message: error.message,
		});
	}
}

async function loginWithLocal(req: express.Request, res: express.Response) {
	const { platformId, serverId } = req.params as Record<string, string>;
	try {
		const requestedClientUrl = normalizeClientUrl(req.query.clientUrl);
		if (requestedClientUrl) (req as any).session.loginClientUrl = requestedClientUrl;

		const platformNode = await PlatformService.getInstance().getPlateformByClientId(platformId);
		const platform = PlatformService.getInstance()._formatPlatform(platformNode);

		const body = req.body;

		const binding = createBrowserBinding();
		const userToken = await UserService.getInstance().login(body, platform.id, binding.hash);
		return await sendResponseToClientUrl(res, platform, platform.url, userToken, undefined, binding.secret);
	} catch (error) {
		console.error(error);
		const accountLocked = error?.status === HttpStatusCode.LOCKED || error?.message === "ACCOUNT_LOCKED";
		const clientUrl = (req as any).session?.loginClientUrl;
		res.redirect(buildLocalLoginFailureUrl(platformId, req.body?.userName, accountLocked, clientUrl));
	}
}

export function buildLocalLoginFailureUrl(platformId: string, userName?: unknown, accountLocked: boolean = false, clientUrl?: unknown): string {
	const query = new URLSearchParams({ error: "true" });
	if (accountLocked) query.set("account_locked", "true");
	if (typeof userName === "string" && userName.length > 0) query.set("userName", userName);
	if (typeof clientUrl === "string" && clientUrl.length > 0) query.set("clientUrl", clientUrl);

	return `/login/${encodeURIComponent(platformId)}?${query.toString()}`;
}

function normalizeClientUrl(value: unknown): string {
	if (value === undefined || value === null || value === "") return "";
	if (typeof value !== "string") throw { status: HttpStatusCode.BAD_REQUEST, message: "invalid clientUrl" };

	const clientUrl = value.trim().replace(/\/$/, "");
	let parsedClientUrl: URL;
	try {
		parsedClientUrl = new URL(clientUrl);
	} catch {
		throw { status: HttpStatusCode.BAD_REQUEST, message: "invalid clientUrl" };
	}
	if (!["http:", "https:"].includes(parsedClientUrl.protocol)) throw { status: HttpStatusCode.BAD_REQUEST, message: "invalid clientUrl" };
	return clientUrl;
}
