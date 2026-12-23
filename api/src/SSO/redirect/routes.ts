import * as express from "express";
import { BuildingOpeningService } from "../../routes/platform/buildingOpeningService";
import { setAuthCookie } from "../../security/authCookie";
import { HttpStatusCode } from "../../utilities/http-status-code";

const MESSAGES: Record<string, string> = {
	OPENING_EXPIRED: "Ce lien a expiré ou a déjà servi.",
	OPENING_OTHER_BROWSER: "Votre session PAM n'a pas été trouvée dans ce navigateur.",
	USER_SESSION_INVALID: "Votre session PAM est terminée.",
	PASSWORD_CHANGE_REQUIRED: "Vous devez d'abord changer votre mot de passe.",
	PLATFORM_PROFILE_REQUIRED: "Votre compte n'a pas accès à ce bâtiment.",
	SAME_COOKIE_NAME: "PAM et ce bâtiment utilisent le même nom de cookie de session : un administrateur doit changer AUTH_COOKIE_NAME sur l'un des deux.",
};

/** The browser follows here the opening asked by a PAM (POST /platforms/buildings/{buildingId}/opening). */
export function registerRedirectToBosRoute(app: express.Application) {
	app.get("/tokens/redirect/:openingId", async (req: express.Request, res: express.Response) => {
		res.set("Cache-Control", "no-store");
		try {
			const { session, cookieName, clientUrl, bindingSecret } = await BuildingOpeningService.getInstance().open(req.params.openingId as string, req.headers.cookie);
			setAuthCookie(res, session.token, session.expieredToken, cookieName, bindingSecret);
			return res.redirect(clientUrl);
		} catch (error: any) {
			if (!error?.status) console.error("Building opening failed:", error?.message);
			const message = MESSAGES[error?.message] || "Le portail de ce bâtiment n'a pas pu être ouvert.";
			return res
				.status(error?.status || HttpStatusCode.INTERNAL_SERVER_ERROR)
				.type("html")
				.send(`<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>Ouverture impossible</title></head><body><h1>Ouverture impossible</h1><p>${message}</p><p>Retournez dans PAM, puis cliquez de nouveau sur « Ouvrir le portail ».</p></body></html>`);
		}
	});
}
