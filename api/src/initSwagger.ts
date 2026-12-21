import * as express from "express";
import * as path from "path";
import swaggerUi = require("swagger-ui-express");
// loaded with require() as with the former "module": "commonjs" emit (a dynamic import() of JSON is ESM in node20 mode)
import swaggerDocument = require("./swagger/swagger.json");

const swaggerOption = {
	swaggerOptions: {
		swaggerDefinition: {
			info: {
				"x-logo": {
					url: "/admin/logo",
				},
				"x-favicon": {
					url: "/admin/favicon",
				},
			},
		},
	},
	customCss: ".topbar-wrapper img {content: url(/admin/logo);} .swagger-ui .topbar {background: #dbdbdb;}",
};

const swaggerFile = path.resolve(__dirname, "./swagger/swagger.json");

export function initSwagger(app: express.Express) {
	app.use("/admin/swagger.json", (req, res) => {
		res.sendFile(swaggerFile);
	});

	app.get("/admin/logo", (req, res) => {
		res.sendFile("spinalcore.png", {
			root: path.resolve(__dirname, "../assets"),
		});
	});

	// app.use("/admin_docs", swaggerUi.serve, async (req, res) => {
	// return res.send(swaggerUi.generateHTML(await import("../swagger/swagger.json"), swaggerOption))
	// });

	app.use("/docs", swaggerUi.serve, async (req: express.Request, res: express.Response, next: express.NextFunction) => {
		return swaggerUi.setup(swaggerDocument, swaggerOption)(req, res, next);
	});
}
