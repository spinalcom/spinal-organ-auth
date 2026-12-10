const assert = require("assert").strict;
const jwt = require("jsonwebtoken");
const { TokensService } = require("../src/routes/tokens/tokenService");
const {
    DEFAULT_APPLICATION_TOKEN_TTL_MINUTES,
    DEFAULT_AUTHORIZATION_CODE_TTL_MINUTES,
    DEFAULT_BOS_ADMIN_TOKEN_RENEWAL_GRACE_MINUTES,
    DEFAULT_BOS_ADMIN_TOKEN_TTL_MINUTES,
    DEFAULT_CODE_TOKEN_TTL_MINUTES,
    DEFAULT_PASSWORD_CHANGE_TOKEN_TTL_MINUTES,
    DEFAULT_REFRESH_TOKEN_TTL_MINUTES,
    DEFAULT_USER_TOKEN_TTL_MINUTES,
    getApplicationTokenTtlSeconds,
    getAuthorizationCodeTtlSeconds,
    getBosAdminTokenRenewalGraceSeconds,
    getBosAdminTokenTtlSeconds,
    getCodeTokenTtlSeconds,
    getPasswordChangeTokenTtlSeconds,
    getRefreshTokenTtlSeconds,
    getUserTokenTtlSeconds,
    hasValidStoredLifetime,
    hasValidTokenLifetime,
} = require("../src/security/tokenLifetime");

const ENV_KEYS = [
    "APPLICATION_TOKEN_TTL_MINUTES",
    "AUTHORIZATION_CODE_TTL_MINUTES",
    "BOS_ADMIN_TOKEN_RENEWAL_GRACE_MINUTES",
    "BOS_ADMIN_TOKEN_TTL_MINUTES",
    "CODE_TOKEN_TTL_MINUTES",
    "PASSWORD_CHANGE_TOKEN_TTL_MINUTES",
    "REFRESH_TOKEN_TTL_MINUTES",
    "USER_TOKEN_TTL_MINUTES",
];

describe("absolute token lifetime policy", () => {
    const originalEnvironment = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
    const originalTokenSecret = process.env.TOKEN_SECRET;

    afterEach(() => {
        for (const key of ENV_KEYS) {
            if (originalEnvironment[key] === undefined) delete process.env[key];
            else process.env[key] = originalEnvironment[key];
        }
        if (originalTokenSecret === undefined) delete process.env.TOKEN_SECRET;
        else process.env.TOKEN_SECRET = originalTokenSecret;
    });

    it("uses documented defaults when every environment setting is absent", () => {
        for (const key of ENV_KEYS) delete process.env[key];

        assert.equal(getCodeTokenTtlSeconds(), DEFAULT_CODE_TOKEN_TTL_MINUTES * 60);
        assert.equal(getUserTokenTtlSeconds(), DEFAULT_USER_TOKEN_TTL_MINUTES * 60);
        assert.equal(getApplicationTokenTtlSeconds(), DEFAULT_APPLICATION_TOKEN_TTL_MINUTES * 60);
        assert.equal(getPasswordChangeTokenTtlSeconds(), DEFAULT_PASSWORD_CHANGE_TOKEN_TTL_MINUTES * 60);
        assert.equal(getRefreshTokenTtlSeconds(), DEFAULT_REFRESH_TOKEN_TTL_MINUTES * 60);
        assert.equal(getAuthorizationCodeTtlSeconds(), DEFAULT_AUTHORIZATION_CODE_TTL_MINUTES * 60);
        assert.equal(getBosAdminTokenTtlSeconds(), DEFAULT_BOS_ADMIN_TOKEN_TTL_MINUTES * 60);
        assert.equal(getBosAdminTokenRenewalGraceSeconds(), DEFAULT_BOS_ADMIN_TOKEN_RENEWAL_GRACE_MINUTES * 60);
    });

    it("falls back to defaults for empty, invalid, zero and negative settings", () => {
        const invalidValues = ["", "invalid", "0", "-1"];
        const getters = [
            ["CODE_TOKEN_TTL_MINUTES", getCodeTokenTtlSeconds, DEFAULT_CODE_TOKEN_TTL_MINUTES],
            ["USER_TOKEN_TTL_MINUTES", getUserTokenTtlSeconds, DEFAULT_USER_TOKEN_TTL_MINUTES],
            ["APPLICATION_TOKEN_TTL_MINUTES", getApplicationTokenTtlSeconds, DEFAULT_APPLICATION_TOKEN_TTL_MINUTES],
            ["PASSWORD_CHANGE_TOKEN_TTL_MINUTES", getPasswordChangeTokenTtlSeconds, DEFAULT_PASSWORD_CHANGE_TOKEN_TTL_MINUTES],
            ["REFRESH_TOKEN_TTL_MINUTES", getRefreshTokenTtlSeconds, DEFAULT_REFRESH_TOKEN_TTL_MINUTES],
            ["AUTHORIZATION_CODE_TTL_MINUTES", getAuthorizationCodeTtlSeconds, DEFAULT_AUTHORIZATION_CODE_TTL_MINUTES],
        ];

        for (const [key, getter, defaultMinutes] of getters) {
            for (const value of invalidValues) {
                process.env[key] = value;
                assert.equal(getter(), defaultMinutes * 60, `${key}=${JSON.stringify(value)}`);
            }
        }
    });

    it("uses the configured application and password-change ceilings when issuing JWTs", () => {
        process.env.TOKEN_SECRET = "absolute-token-lifetime-test-secret";
        process.env.APPLICATION_TOKEN_TTL_MINUTES = "30";
        process.env.PASSWORD_CHANGE_TOKEN_TTL_MINUTES = "5";
        const service = TokensService.getInstance();

        const application = jwt.verify(service.generateToken({ applicationId: "app-1" }, "application"), process.env.TOKEN_SECRET);
        const passwordChange = jwt.verify(service.generateToken({ userId: "user-1", mustChangePassword: true }, "user"), process.env.TOKEN_SECRET);

        assert.equal(application.exp - application.iat, 30 * 60);
        assert.equal(passwordChange.exp - passwordChange.iat, 5 * 60);
    });

    it("rejects existing access tokens exceeding a newly configured ceiling", () => {
        process.env.USER_TOKEN_TTL_MINUTES = "30";
        const now = 2_000_000_000;
        const metadata = { actor: "user", userId: "user-1", createdToken: (now - 60) * 1000, expieredToken: (now + 3540) * 1000 };

        assert.equal(hasValidTokenLifetime(metadata, undefined, now), false);
        metadata.expieredToken = (now + 1740) * 1000;
        assert.equal(hasValidTokenLifetime(metadata, undefined, now), true);
    });

    it("enforces absolute ceilings on stored OAuth refresh tokens and authorization codes", () => {
        const now = 2_000_000_000_000;
        assert.equal(hasValidStoredLifetime(now - 60_000, now + 240_000, 300, now), true);
        assert.equal(hasValidStoredLifetime(now - 60_000, now + 600_000, 300, now), false);
        assert.equal(hasValidStoredLifetime(now - 600_000, now - 1, 300, now), false);
    });
});
