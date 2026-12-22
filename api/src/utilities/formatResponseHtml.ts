import { IPlatform } from "../routes/platform/platform.model";
import { PlatformService } from "../routes/platform/platformServices";
import { setAuthCookie } from "../security/authCookie";

// clientUrl: given by flows that cannot read the session, such as the SAML response, which the IdP
// posts from another site without the SameSite=lax session cookie (see SSO/saml/samlLoginState).
export async function sendResponseToClientUrl(res: any, platform: IPlatform, apiUrl: string, data: { [key: string]: any }, clientUrlFromLogin?: string, bindingSecret?: string) {
	const session = res.req?.session as any;
	const clientUrl = clientUrlFromLogin || session?.loginClientUrl;
	if (typeof clientUrl !== "string" || clientUrl.length === 0) throw new Error("LOGIN_CLIENT_URL_NOT_FOUND");
	const loginConfig = await PlatformService.getInstance().getPlatformLoginConfig(apiUrl, clientUrl);
	if (!loginConfig) throw new Error("PLATFORM_LOGIN_CONFIG_NOT_FOUND");
	if (typeof data?.token !== "string" || data.token.length === 0) throw new Error("INVALID_AUTH_TOKEN");

	setAuthCookie(res, data.token, data.expieredToken, loginConfig.cookieName, bindingSecret);
	if (session) delete session.loginClientUrl;
	return res.redirect(loginConfig.clientUrl);
}
