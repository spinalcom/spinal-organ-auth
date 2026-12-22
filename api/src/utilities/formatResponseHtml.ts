import { createCipheriv, createHash, randomBytes } from "crypto";
import { IPlatform } from "../routes/platform/platform.model";
import { PlatformService } from "../routes/platform/platformServices";
import { setAuthCookie } from "../security/authCookie";

const ENCRYPTION_VERSION = "v1";
const ENCRYPTION_ALGORITHM = "aes-256-gcm";

function encodeBase64Url(value: Buffer): string {
	return value
		.toString("base64")
		.replace(/=/g, "")
		.replace(/\+/g, "-")
		.replace(/\//g, "_");
}

function escapeHtmlAttribute(value: string): string {
	return value.replace(/&/g, "&amp;").replace(/'/g, "&#39;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function encryptClientPayload(data: { [key: string]: any }, clientId: string): string {
	if (typeof clientId !== "string" || clientId.trim().length === 0) throw new Error("INVALID_CLIENT_ID");

	const key = createHash("sha256").update(clientId, "utf8").digest();
	const iv = randomBytes(12);
	const cipher = createCipheriv(ENCRYPTION_ALGORITHM, key, iv);
	const ciphertext = Buffer.concat([cipher.update(JSON.stringify(data), "utf8"), cipher.final()]);
	const authenticationTag = cipher.getAuthTag();

	return [ENCRYPTION_VERSION, encodeBase64Url(iv), encodeBase64Url(authenticationTag), encodeBase64Url(ciphertext)].join(".");
}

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

export function formatResponseHtml(urlCallback: string, data: { [key: string]: any } | string) {
	const serializedData = typeof data === "string" ? data : JSON.stringify(data);
	return `
        <html>
            <body>
                <form id="redirectForm" method="post" action='${escapeHtmlAttribute(urlCallback)}'>
                    <input type="hidden" name="data" value='${escapeHtmlAttribute(serializedData)}' />
                </form>

                <script>
                    document.getElementById('redirectForm').submit();
                </script>
            </body>
        </html>
    `;
}
