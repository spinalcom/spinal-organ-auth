#!/usr/bin/env node
// Completes api/.env of Auth (npm run setup:env in api/).
const USAGE = `Usage: npm run setup:env -- [options]   (in api/)

Completes api/.env from api/.env.example: asks the missing values, keeps the ones
already set, generates TOKEN_SECRET when empty, copies the previous .env to .env.bak-<date>.
Auth serves several platforms: nothing here depends on a portal or an API BOS.

  --answers <file>  JSON answers (ids in brackets), for scripted installs
  --yes             write without confirmation, keep the defaults
  --dry-run         show the changes, write nothing
  --check           check api/.env`;

import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { COOKIE_NAME_PATTERN, createAsker, loadEnv, parseArgs, readEnvValues, real, report, secret, validators, writeChanges } from "./env-tools.mjs";

const api = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const SECRET_KEYS = new Set(["SPINAL_PASSWORD", "TOKEN_SECRET", "REGISTER_KEY", "TOKEN_BOS_ADMIN"]);

// the startup check of Auth (src/utilities/envCheck.ts), once built
function checkAuthEnv(values) {
	const compiled = path.join(api, "dist/utilities/envCheck.js");
	if (!existsSync(compiled)) return { errors: [], warnings: ["dist/utilities/envCheck.js not built: run npm run build for the full check"] };
	return require(compiled).checkAuthEnv(values);
}

async function main() {
	const args = parseArgs(process.argv.slice(2), USAGE);
	if (args.from || args.with) throw new Error("--from and --with do not apply to Auth, which serves several platforms");
	const service = loadEnv({ name: "Auth", env: path.join(api, ".env"), template: path.join(api, ".env.example") });
	const a = service.current;

	if (args.check) {
		process.exit(report(`Auth: ${service.isNew ? "no api/.env yet" : "api/.env"}`, service.isNew ? { errors: ["no api/.env: run npm run setup:env"] } : checkAuthEnv(a)));
	}

	const { ask, close } = createAsker(args);
	console.log("Auth api/.env. Enter keeps the value in parentheses; ids in brackets go in an --answers file.\n");

	const hubHost = await ask("hubHost", "SpinalHub host (without http://)", {
		fallback: real(a.SPINALHUB_IP) || "127.0.0.1",
		validate: (v) => validators.required(v) || (/^https?:\/\//i.test(v) ? "the host only, without http://" : undefined),
	});
	const hubPort = await ask("hubPort", "SpinalHub port", { fallback: real(a.SPINALHUB_PORT) || "", validate: (v) => validators.required(v) || validators.port(v) });
	const hubUserId = await ask("hubUserId", "SpinalHub user id", { fallback: real(a.SPINAL_USER_ID) || "", validate: validators.required });
	const hubPassword = await ask("hubPassword", "SpinalHub user password", { fallback: service.isNew ? "" : real(a.SPINAL_PASSWORD) || "", validate: validators.required, hidden: true });
	const port = await ask("port", "Port of the Auth API", { fallback: real(a.REQUESTS_PORT) || "3000", validate: validators.port });
	const protocol = await ask("protocol", "Protocol of the Auth API (https only without a TLS reverse proxy)", { fallback: real(a.SERVER_PROTOCOL) || "http", validate: validators.oneOf("http", "https") });
	const tls = protocol === "https"
		? {
			SSL_CERT_PATH: await ask("sslCertPath", "Certificate file", { fallback: real(a.SSL_CERT_PATH) || "", validate: validators.required }),
			SSL_KEY_PATH: await ask("sslKeyPath", "Private key file", { fallback: real(a.SSL_KEY_PATH) || "", validate: validators.required }),
		}
		: {};
	const adminCookie = await ask("adminCookieName", "Cookie of the Auth admin session (distinct from every project cookie)", {
		fallback: real(a.AUTH_COOKIE_NAME) || "auth_token",
		validate: (v) => (COOKIE_NAME_PATTERN.test(v) ? (/^token(_|$)/.test(v) ? "must not look like a project cookie (token_…)" : undefined) : "letters, digits, _ and - only"),
	});

	const values = {
		SPINALHUB_IP: hubHost,
		SPINALHUB_PORT: hubPort,
		SPINAL_USER_ID: hubUserId,
		SPINAL_PASSWORD: hubPassword,
		REQUESTS_PORT: port,
		SERVER_PROTOCOL: protocol,
		...tls,
		AUTH_COOKIE_NAME: adminCookie,
		// a new TOKEN_SECRET invalidates every token: only set when there is none
		TOKEN_SECRET: real(a.TOKEN_SECRET) && !service.isNew ? a.TOKEN_SECRET : secret(48),
	};
	const written = await writeChanges(service, values, { args, ask, close, secretKeys: SECRET_KEYS, addedBy: "npm run setup:env" });

	const code = report("\ncheck:", checkAuthEnv(written ? readEnvValues(service.env) : { ...a, ...values }));
	if (written) console.log("\nNext: restart Auth. Each platform registers with the Auth URL and the register key shown in the Auth admin.");
	process.exit(code);
}

main().catch((error) => {
	console.error(`setup:env: ${error.message}`);
	process.exit(1);
});
