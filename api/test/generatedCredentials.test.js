const assert = require("assert").strict;
const bcrypt = require("bcrypt");
const { generateClientId, generateClientSecret, generateInitialPassword } = require("../src/security/generatedCredentials");
const { getPasswordPolicyError } = require("../src/routes/authUser/passwordPolicy");
const { prepareAuthAdminPassword, applyAuthAdminPassword } = require("../src/security/authAdminPassword");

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

    it("validates and stores a generated authAdmin password while clearing lockout state", async () => {
        const values = {
            userName: { get: () => "authAdmin" },
            password: { set: (value) => { values.passwordHash = value; } },
            failedLoginAttempts: { set: (value) => { values.failedLoginAttemptsValue = value; } },
            lockedUntil: { set: (value) => { values.lockedUntilValue = value; } },
        };
        const user = { info: values };
        const password = generateInitialPassword();
        let persistedPassword;

        assert.equal(prepareAuthAdminPassword(user, password), password);
        await applyAuthAdminPassword(user, password, (value) => { persistedPassword = value; });

        assert.equal(await bcrypt.compare(password, values.passwordHash), true);
        assert.equal(values.failedLoginAttemptsValue, 0);
        assert.equal(values.lockedUntilValue, 0);
        assert.equal(persistedPassword, password);
    });

    it("rejects a weak password or a user other than authAdmin", () => {
        const user = { info: { userName: { get: () => "authAdmin" } } };
        assert.throws(() => prepareAuthAdminPassword(user, "weak"), /PASSWORD_TOO_SHORT/);
        assert.throws(
            () => prepareAuthAdminPassword({ info: { userName: { get: () => "alice" } } }, generateInitialPassword()),
            /AUTH_ADMIN_NOT_FOUND/,
        );
    });
});
