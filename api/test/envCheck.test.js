const assert = require("assert").strict;
const { checkAuthEnv } = require("../src/utilities/envCheck");

const valid = {
	SPINAL_USER_ID: "admin",
	SPINAL_PASSWORD: "test-password",
	SPINALHUB_IP: "127.0.0.1",
	SPINALHUB_PORT: "7777",
	REQUESTS_PORT: "3000",
	TOKEN_SECRET: "a-long-enough-test-secret-value",
};

describe("api/.env check at startup", () => {
	it("accepts a complete .env", () => {
		assert.deepEqual(checkAuthEnv(valid), { errors: [], warnings: [] });
	});

	it("names each missing or template value", () => {
		const { errors } = checkAuthEnv({ ...valid, SPINAL_PASSWORD: "change-me", TOKEN_SECRET: "", SPINALHUB_PORT: "" });
		assert.match(errors.join("\n"), /SPINAL_PASSWORD is still the template value/);
		assert.match(errors.join("\n"), /TOKEN_SECRET is missing/);
		assert.match(errors.join("\n"), /SPINALHUB_PORT is missing/);
	});

	it("refuses wrong formats", () => {
		const { errors } = checkAuthEnv({ ...valid, SPINALHUB_IP: "http://hub", USER_TOKEN_TTL_MINUTES: "1h", CORS_ORIGINS: "https://admin.test/", AUTH_COOKIE_SAME_SITE: "loose", SERVER_PROTOCOL: "https" });
		for (const pattern of [/without http/, /USER_TOKEN_TTL_MINUTES/, /CORS_ORIGINS/, /AUTH_COOKIE_SAME_SITE/, /SSL_CERT_PATH is required/]) assert.match(errors.join("\n"), pattern);
	});

	it("warns on risky values without stopping", () => {
		const { errors, warnings } = checkAuthEnv({ ...valid, NODE_TLS_REJECT_UNAUTHORIZED: "0", AUTH_COOKIE_DOMAIN: "example.test" });
		assert.equal(errors.length, 0);
		assert.equal(warnings.length, 2);
	});
});
