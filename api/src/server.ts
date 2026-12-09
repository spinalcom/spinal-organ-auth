/*
 * Copyright 2021 SpinalCom - www.spinalcom.com
 *
 * This file is part of SpinalCore.
 *
 * Please read all of the following terms and conditions
 * of the Free Software license Agreement ("Agreement")
 * carefully.
 *
 * This Agreement is a legally binding contract between
 * the Licensee (as defined below) and SpinalCom that
 * sets forth the terms and conditions that govern your
 * use of the Program. By installing and/or using the
 * Program, you agree to abide by all the terms and
 * conditions stated or referenced herein.
 *
 * If you do not agree to abide by these terms and
 * conditions, do not demonstrate your acceptance and do
 * not install or use the Program.
 * You should have received a copy of the license along
 * with this file. If not, see
 * <http://resources.spinalcom.com/licenses.pdf>.
 */
import express = require("express");
import fileUpload = require("express-fileupload");
import cors = require("cors");
import morgan = require("morgan");
import passport = require("passport");
import session = require("express-session");
import * as https from "https";
import * as fs from "fs";
import * as path from "path";

import config, { getCorsAllowedOrigins } from "./config";
import { RegisterRoutes } from "./routes";
import { ValidateError } from "tsoa";
import { AuthError } from "./security/AuthError";
import { LogWithServer, redirectToLoginPage } from "./loginRoute";
import { RegisterSamlRoutes } from "./SSO/saml/routes";
import { registerOAuthRoutes } from "./SSO/oauth/routes";
import { RegisterOpenIdRoutes } from "./SSO/openid/routes";
import { registerRedirectToBosRoute } from "./SSO/redirect/routes";
import { initSwagger } from "./initSwagger";
import { auditContextMiddleware } from "./routes/logs/auditContext";
import { buildApiErrorResponse, getErrorStatus } from "./utilities/apiErrorResponse";
import { OperationError } from "./utilities/operation-error";
import { getAuthCookieOptions } from "./security/authCookie";
import { derivePlatformEndpoints } from "./routes/platform/platformPayloadValidation";

// const jsonFile = require("../build/swagger.json");
// var history = require("connect-history-api-fallback");

function Server(): express.Express {
	const vueClientPath = path.resolve(__dirname, "../../vue-client/dist");
	const authorizationPagePath = path.resolve(__dirname, "../authorizationPage");

	const app: any = express();
	const secureCookies = Boolean(getAuthCookieOptions().secure);
	const sessionSecret = process.env.TOKEN_SECRET;
	if (!sessionSecret) throw new Error("MISSING_TOKEN_SECRET");
	if (secureCookies) app.set("trust proxy", 1);

	app.set("view engine", "ejs");

	// enable files upload
	app.use(auditContextMiddleware);
	app.use(fileUpload({ createParentPath: true }));
	app.use(morgan("tiny"));
	const allowedOrigins = getCorsAllowedOrigins();
	app.use(cors({ origin: allowedOrigins.length ? allowedOrigins : "*", credentials: true }));
	app.disable("x-powered-by");
	app.set("query parser", "extended"); // Express 4 default (qs)
	app.use(express.json());
	app.use(express.urlencoded({ extended: true }));
	app.use((req, res, next) => {
		if (req.body === undefined) req.body = {}; // Express 4 body parsers always set it
		next();
	});
	app.use("/platforms", (req, res, next) => {
		if (req.method !== "POST" || req.path !== "/" || !req.body || Array.isArray(req.body) || typeof req.body.url !== "string") return next();
		try {
			Object.assign(req.body, derivePlatformEndpoints(req.body.url));
		} catch (error) {
			return next(error);
		}
		return next();
	});
	app.use(
		session({
			secret: sessionSecret,
			resave: false,
			saveUninitialized: false,
			cookie: {
				httpOnly: true,
				secure: secureCookies,
				sameSite: "lax",
				maxAge: 60 * 60 * 1000,
			},
		}),
	);
	app.use(passport.initialize());
	app.use(passport.session());

	app.use("/auth_static", express.static(authorizationPagePath));
	app.use(express.static(vueClientPath));

	// Register routes here !!!!
	registerOAuthRoutes(app);
	RegisterSamlRoutes(app);
	RegisterOpenIdRoutes(app);
	registerRedirectToBosRoute(app);
	RegisterRoutes(app);

	app.get("/login/:plateformClientId", redirectToLoginPage);
	app.post("/login/:platformId/:serverId", LogWithServer);

	// Page to authorize the client
	app.get("/authorize", (req, res) => {
		try {
			const myRelativePath = path.resolve(authorizationPagePath, "index.ejs");
			res.render(myRelativePath, { name: "Moussa" });
		} catch (error) {
			console.error(error);
			res.status(500).send("Internal Server Error");
		}
	});

	// Initialize Swagger documentation
	initSwagger(app);

	// client Page
	app.get("/{*splat}", (req, res) => res.sendFile(path.resolve(vueClientPath, "index.html")));

	app.use(errorHandler);

	// launch the server
	if (process.env.SERVER_PROTOCOL === "https") {
		const sslOptions = { key: fs.readFileSync(process.env.SSL_KEY_PATH), cert: fs.readFileSync(process.env.SSL_CERT_PATH) };
		https.createServer(sslOptions, app).listen(config.api.port, () => console.log(`app listening at https://localhost:${config.api.port} ....`));
	} else {
		app.listen(config.api.port, () => console.log(`app listening at http://localhost:${config.api.port} ....`));
	}

	return app;
}

export default Server;

function errorHandler(err: unknown, req: express.Request, res: express.Response, next: express.NextFunction): express.Response | void {
	if (res.headersSent) {
		// Express 5 also forwards errors of async handlers here, possibly after the response was sent
		console.error(err);
		return;
	}
	if (err instanceof ValidateError || err instanceof AuthError || err instanceof OperationError || err instanceof Error) {
		const status = getErrorStatus(err);
		return res.status(status).json(buildApiErrorResponse(err, status));
	}

	next();
}
