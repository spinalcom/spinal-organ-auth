const assert = require("assert").strict;
const jwt = require("jsonwebtoken");
const { TokensService } = require("../src/routes/tokens/tokenService");
const {
    DEFAULT_CODE_TOKEN_TTL_MINUTES,
    MAX_CODE_TOKEN_TTL_MINUTES,
    DEFAULT_USER_TOKEN_TTL_MINUTES,
    getCodeTokenTtlSeconds,
    getUserTokenTtlSeconds,
    hasValidCodeTokenLifetime,
} = require("../src/security/tokenLifetime");

describe("code token lifetime", () => {
    const originalTokenSecret = process.env.TOKEN_SECRET;
    const originalCodeTokenTtl = process.env.CODE_TOKEN_TTL_MINUTES;
    const originalUserTokenTtl = process.env.USER_TOKEN_TTL_MINUTES;

    afterEach(() => {
        if (originalTokenSecret === undefined) delete process.env.TOKEN_SECRET;
        else process.env.TOKEN_SECRET = originalTokenSecret;

        if (originalCodeTokenTtl === undefined) delete process.env.CODE_TOKEN_TTL_MINUTES;
        else process.env.CODE_TOKEN_TTL_MINUTES = originalCodeTokenTtl;

        if (originalUserTokenTtl === undefined) delete process.env.USER_TOKEN_TTL_MINUTES;
        else process.env.USER_TOKEN_TTL_MINUTES = originalUserTokenTtl;
    });

    it("issues code tokens with the configured short lifetime", () => {
        process.env.TOKEN_SECRET = "test-secret";
        process.env.CODE_TOKEN_TTL_MINUTES = "5";

        const token = TokensService.getInstance().generateToken({ codeId: "code-1" }, "code");
        const decoded = jwt.verify(token, process.env.TOKEN_SECRET);

        assert.equal(decoded.exp - decoded.iat, 300);
    });

    it("uses a safe default and caps unsafe configuration", () => {
        delete process.env.CODE_TOKEN_TTL_MINUTES;
        assert.equal(getCodeTokenTtlSeconds(), DEFAULT_CODE_TOKEN_TTL_MINUTES * 60);

        process.env.CODE_TOKEN_TTL_MINUTES = "525960000";
        assert.equal(getCodeTokenTtlSeconds(), MAX_CODE_TOKEN_TTL_MINUTES * 60);

        process.env.CODE_TOKEN_TTL_MINUTES = "not-a-number";
        assert.equal(getCodeTokenTtlSeconds(), DEFAULT_CODE_TOKEN_TTL_MINUTES * 60);
    });

    it("issues user tokens with the configured lifetime in minutes", () => {
        process.env.TOKEN_SECRET = "test-secret";
        process.env.USER_TOKEN_TTL_MINUTES = "60";

        const token = TokensService.getInstance().generateToken({ userId: "user-1" }, "user");
        const decoded = jwt.verify(token, process.env.TOKEN_SECRET);

        assert.equal(decoded.exp - decoded.iat, 60 * 60);
        assert.equal(getUserTokenTtlSeconds(), 60 * 60);

        delete process.env.USER_TOKEN_TTL_MINUTES;
        assert.equal(getUserTokenTtlSeconds(), DEFAULT_USER_TOKEN_TTL_MINUTES * 60);
    });

    it("rejects legacy code tokens whose claim exceeds the server policy", () => {
        process.env.CODE_TOKEN_TTL_MINUTES = "10";
        const now = 2_000_000;
        const metadata = { userId: "code-1", applicationId: "code-1" };

        assert.equal(hasValidCodeTokenLifetime(metadata, { iat: now - 60, exp: now + 31_557_600_000 }, now), false);
        assert.equal(hasValidCodeTokenLifetime(metadata, { iat: now - 60, exp: now + 540 }, now), true);
    });

    it("does not apply the code-token cap to normal user tokens", () => {
        process.env.CODE_TOKEN_TTL_MINUTES = "10";
        const now = 2_000_000;

        assert.equal(hasValidCodeTokenLifetime({ actor: "user", userId: "user-1" }, { iat: now - 60, exp: now + 86_400 }, now), true);
    });

    it("purges legacy overlong code tokens from the graph", async () => {
        process.env.CODE_TOKEN_TTL_MINUTES = "10";
        const service = TokensService.getInstance();
        const originalGetAllTokensNode = service.getAllTokensNode;
        const originalRemoveToken = service.removeToken;
        const now = Math.floor(Date.now() / 1000);
        const removed = [];
        const scalar = (value) => ({ get: () => value });
        const legacyToken = {
            info: {
                actor: scalar("code"),
                createdToken: scalar(now - 60),
                expieredToken: scalar(now + 31_557_600_000),
            },
        };

        service.getAllTokensNode = async () => [legacyToken];
        service.removeToken = async (token) => {
            removed.push(token);
            return true;
        };

        try {
            await service.purgeInvalidToken();
            assert.deepEqual(removed, [legacyToken]);
        } finally {
            service.getAllTokensNode = originalGetAllTokensNode;
            service.removeToken = originalRemoveToken;
        }
    });
});
