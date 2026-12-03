const assert = require("assert").strict;
const { generateClientId, generateClientSecret, generateInitialPassword } = require("../src/security/generatedCredentials");
const { getPasswordPolicyError } = require("../src/routes/authUser/passwordPolicy");

describe("server-generated credentials", () => {
    it("generates distinct, URL-safe client credentials", () => {
        const ids = new Set(Array.from({ length: 20 }, generateClientId));
        const secrets = new Set(Array.from({ length: 20 }, generateClientSecret));

        assert.equal(ids.size, 20);
        assert.equal(secrets.size, 20);
        for (const value of [...ids, ...secrets]) assert.match(value, /^[A-Za-z0-9_-]+$/);
    });

    it("generates passwords accepted by the password policy", () => {
        for (let index = 0; index < 20; index++) {
            assert.equal(getPasswordPolicyError(generateInitialPassword(), "alice"), null);
        }
    });
});
