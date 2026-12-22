import * as express from "express";
import spinalPassportSaml from ".";
import { HttpStatusCode } from "../../utilities/http-status-code";
import { sendResponseToClientUrl } from "../../utilities/formatResponseHtml";
import { convertSSOData } from "../utils";
import { createBrowserBinding } from "../../security/browserBinding";

// Errors the user can act on; anything else is answered with a generic message.
const SAML_ERRORS: { [code: string]: string } = {
	SAML_LOGIN_EXPIRED: "The SAML login has expired or was already used, start the login again.",
	SAML_SERVER_NOT_FOUND: "Unknown SAML authentication server.",
	SAML_SERVER_NOT_ALLOWED_FOR_PLATFORM: "This authentication server is not enabled for this platform.",
	SAML_UNEXPECTED_ISSUER: "The SAML response does not come from the identity provider of this server.",
	INVALID_SAML_SERVER_CONFIG: "The SAML authentication server is not fully configured.",
};

function samlErrorMessage(error: any): string {
	return SAML_ERRORS[error?.message] || "SAML authentication failed.";
}

export function RegisterSamlRoutes(app: express.Application) {
	app.get("/saml/login/", async (req: express.Request, res: express.Response, next: express.NextFunction) => {
		const { platformId, serverId } = req.query;
		if (typeof platformId !== "string" || !platformId) return res.status(HttpStatusCode.BAD_REQUEST).send({ message: "no platform specified" });
		if (typeof serverId !== "string" || !serverId) return res.status(HttpStatusCode.BAD_REQUEST).send({ message: "no authentication server specified" });

		try {
			await spinalPassportSaml.startLogin(req, { platformId, serverId });
		} catch (error: any) {
			const query = new URLSearchParams({ error: "true", error_description: samlErrorMessage(error) });
			return res.redirect(`/login/${encodeURIComponent(platformId)}?${query.toString()}`);
		}

		spinalPassportSaml.auth("saml", { session: false }, (err: any) => {
			const query = new URLSearchParams({ error: "true", error_description: samlErrorMessage(err) });
			return res.redirect(`/login/${encodeURIComponent(platformId)}?${query.toString()}`);
		})(req, res, next);
	});

	app.post("/callback", (req, res, next) => {
		spinalPassportSaml.auth("saml", { session: false }, async (err: any, data: any) => {
			if (err || !data?.platform) {
				if (err) console.error("SAML login refused:", err?.message);
				return res.status(HttpStatusCode.BAD_REQUEST).send({ status: HttpStatusCode.BAD_REQUEST, message: samlErrorMessage(err) });
			}

			try {
				const binding = createBrowserBinding();
				const resData: any = await convertSSOData(data.user, data.platform, binding.hash);
				res.status(HttpStatusCode.OK);
				return await sendResponseToClientUrl(res, data.platform, data.platform.url, resData, data.clientUrl, binding.secret);
			} catch (error: Error | any) {
				const query = new URLSearchParams({ error: "true", error_description: error?.message || "SAML authentication failed." });
				return res.redirect(`/login/${encodeURIComponent(data.platform.clientId || data.platform.id)}?${query.toString()}`);
			}
		})(req, res, next);
	});
}
