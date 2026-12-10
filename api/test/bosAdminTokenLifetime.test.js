const assert = require("assert").strict;
const jwt = require("jsonwebtoken");
const bcrypt = require("bcrypt");
const axios = require("axios").default;
const { PlatformService } = require("../src/routes/platform/platformServices");
const { TokensService } = require("../src/routes/tokens/tokenService");
const { LogsService } = require("../src/routes/logs/logService");
const {
    DEFAULT_BOS_ADMIN_TOKEN_RENEWAL_GRACE_MINUTES,
    DEFAULT_BOS_ADMIN_TOKEN_TTL_MINUTES,
    MAX_BOS_ADMIN_TOKEN_RENEWAL_GRACE_MINUTES,
    canRenewBosAdminToken,
    getBosAdminTokenRenewalGraceSeconds,
    getBosAdminTokenTtlSeconds,
    hasValidBosAdminTokenLifetime,
} = require("../src/security/tokenLifetime");

describe("BOS administrator token lifetime", () => {
    const originalTokenSecret = process.env.TOKEN_SECRET;
    const originalTtl = process.env.BOS_ADMIN_TOKEN_TTL_MINUTES;
    const originalRenewalGrace = process.env.BOS_ADMIN_TOKEN_RENEWAL_GRACE_MINUTES;

    beforeEach(() => {
        process.env.TOKEN_SECRET = "bos-admin-token-test-secret";
    });

    afterEach(() => {
        if (originalTokenSecret === undefined) delete process.env.TOKEN_SECRET;
        else process.env.TOKEN_SECRET = originalTokenSecret;

        if (originalTtl === undefined) delete process.env.BOS_ADMIN_TOKEN_TTL_MINUTES;
        else process.env.BOS_ADMIN_TOKEN_TTL_MINUTES = originalTtl;

        if (originalRenewalGrace === undefined) delete process.env.BOS_ADMIN_TOKEN_RENEWAL_GRACE_MINUTES;
        else process.env.BOS_ADMIN_TOKEN_RENEWAL_GRACE_MINUTES = originalRenewalGrace;
    });

    it("only renews a correctly identified credential during the short grace window", () => {
        process.env.BOS_ADMIN_TOKEN_TTL_MINUTES = "60";
        process.env.BOS_ADMIN_TOKEN_RENEWAL_GRACE_MINUTES = "10";
        const now = 2_000_000;
        const claims = { actor: "platform", platformName: "BOS Vosges", iat: now - 3605, exp: now - 5 };

        assert.equal(canRenewBosAdminToken(claims, "BOS Vosges", now), true);
        assert.equal(canRenewBosAdminToken({ ...claims, exp: now - 601 }, "BOS Vosges", now), false);
        assert.equal(canRenewBosAdminToken(claims, "Another BOS", now), false);
        assert.equal(canRenewBosAdminToken({ ...claims, actor: "user" }, "BOS Vosges", now), false);
    });

    it("uses a bounded renewal grace configuration", () => {
        delete process.env.BOS_ADMIN_TOKEN_RENEWAL_GRACE_MINUTES;
        assert.equal(getBosAdminTokenRenewalGraceSeconds(), DEFAULT_BOS_ADMIN_TOKEN_RENEWAL_GRACE_MINUTES * 60);

        process.env.BOS_ADMIN_TOKEN_RENEWAL_GRACE_MINUTES = "10000";
        assert.equal(getBosAdminTokenRenewalGraceSeconds(), MAX_BOS_ADMIN_TOKEN_RENEWAL_GRACE_MINUTES * 60);
    });

    it("exchanges a recently expired stored credential for a new token", async () => {
        process.env.BOS_ADMIN_TOKEN_TTL_MINUTES = "60";
        process.env.BOS_ADMIN_TOKEN_RENEWAL_GRACE_MINUTES = "10";
        const platformService = PlatformService.getInstance();
        const logsService = LogsService.getInstance();
        const originalGetPlatformByClientId = platformService.getPlatformByClientId;
        const originalCreateLog = logsService.createLog;
        const now = Math.floor(Date.now() / 1000);
        const expiredToken = jwt.sign(
            { actor: "platform", platformName: "BOS Vosges", iat: now - 3605 },
            process.env.TOKEN_SECRET,
            { expiresIn: 3600 },
        );
        let storedToken = expiredToken;
        const platform = {
            getName: () => ({ get: () => "BOS Vosges" }),
            info: {
                TokenBosAdmin: {
                    get: () => storedToken,
                },
                mod_attr: (key, value) => {
                    if (key === "TokenBosAdmin") storedToken = value;
                },
            },
        };
        platformService.getPlatformByClientId = async () => platform;
        logsService.createLog = async () => undefined;

        try {
            const renewedToken = await platformService.updatePlatformToken({ clientId: "client-id", token: expiredToken });
            assert.notEqual(renewedToken, expiredToken);
            assert.equal(storedToken, renewedToken);
            assert.equal(jwt.verify(renewedToken, process.env.TOKEN_SECRET).platformName, "BOS Vosges");
        } finally {
            platformService.getPlatformByClientId = originalGetPlatformByClientId;
            logsService.createLog = originalCreateLog;
        }
    });

    it("issues a correctly identified short-lived platform token", () => {
        process.env.BOS_ADMIN_TOKEN_TTL_MINUTES = "30";

        const token = PlatformService.getInstance().generateTokenBosAdmin("BOS Vosges");
        const decoded = jwt.verify(token, process.env.TOKEN_SECRET);

        assert.equal(decoded.platformName, "BOS Vosges");
        assert.equal(decoded.actor, "platform");
        assert.equal(decoded.exp - decoded.iat, 30 * 60);
    });

    it("uses fresh, audience- and operation-bound tokens for both Auth-to-BOS calls", async () => {
        const service = PlatformService.getInstance();
        const originalLookup = service.getPlatformsNodes;
        const originalGet = axios.get;
        const originalPut = axios.put;
        const platform = {
            getId: () => ({ get: () => "platform-a" }),
            getName: () => ({ get: () => "BOS A" }),
            getType: () => ({ get: () => "Platform" }),
            info: {
                url: { get: () => "https://bos.example.test" },
                statusPlatform: { get: () => "connected" },
                mod_attr: () => undefined,
            },
        };
        service.getPlatformsNodes = async () => [platform];
        const tokens = [];
        function ticket(config) {
            assert.equal(config.maxRedirects, 0);
            assert.match(config.headers.Authorization, /^AuthPlatform /);
            const token = config.headers.Authorization.split(" ")[1];
            tokens.push(token);
            return token;
        }
        axios.put = async (url, _, config) => {
            assert.equal(url, "https://bos.example.test/api/v1/update_data");
            const token = ticket(config);
            assert.equal(service.verifyBosRequestToken(token, "platform-a", "sync"), true);
            assert.equal(service.verifyBosRequestToken(token, "platform-b", "sync"), false);
            assert.equal(service.verifyBosRequestToken(token, "platform-a", "login-config"), false);
        };
        axios.get = async (url, config) => {
            assert.equal(url, "https://bos.example.test/api/v1/get_bos_cookie_name");
            assert.equal(service.verifyBosRequestToken(ticket(config), "platform-a", "login-config"), true);
            return { data: { name: "bos_token", clientUrl: "https://portal.example.test" } };
        };
        try {
            await service.sendUpdatePlatformDataRequest("platform-a");
            await service.sendUpdatePlatformDataRequest("platform-a");
            assert.notEqual(tokens[0], tokens[1]);
            assert.equal((await service.getPlatformLoginConfig("https://bos.example.test/", "https://portal.example.test")).cookieName, "bos_token");
            assert.equal(await service.getPlatformLoginConfig("https://bos.example.test.evil.test", "https://portal.example.test"), undefined);
            const { iat, exp, ...claims } = jwt.decode(tokens[0]);
            assert.equal(exp - iat, 60);
            const expired = jwt.sign({ ...claims, iat: iat - 61 }, process.env.TOKEN_SECRET, { expiresIn: 60 });
            assert.equal(service.verifyBosRequestToken(expired, "platform-a", "sync"), false);
        } finally {
            service.getPlatformsNodes = originalLookup;
            axios.get = originalGet;
            axios.put = originalPut;
        }
    });

    it("recovers a legacy platform after administrative secret rotation without re-registering", async () => {
        process.env.BOS_ADMIN_TOKEN_TTL_MINUTES = "60";
        const service = PlatformService.getInstance();
        const logs = LogsService.getInstance();
        const originalLookup = service.getPlatformByClientId;
        const originalPlatformLookup = service.getPlatformsNodes;
        const originalLog = logs.createLog;
        const secret = "test-platform-client-secret";
        let hash = await bcrypt.hash(secret, 4);
        const iat = Math.floor(Date.now() / 1000) - 86_400;
        const expired = jwt.sign({ actor: "platform", platformName: "BOS Vosges", iat }, process.env.TOKEN_SECRET, { expiresIn: "60m" });
        const updates = [];
        let current = expired;
        let status = "connected";
        const platform = {
            getName: () => ({ get: () => "BOS Vosges" }),
            info: {
                statusPlatform: { get: () => status },
                clientId: { get: () => "client-id" },
                clientSecret: { get: () => hash, set: (value) => { updates.push("clientSecret"); hash = value; } },
                TokenBosAdmin: { get: () => current },
                mod_attr: (key, value) => { updates.push(key); current = value; },
            },
        };
        service.getPlatformByClientId = async (id) => id === "client-id" ? platform : undefined;
        service.getPlatformsNodes = async (id) => id === "existing-platform-id" ? [platform] : [];
        logs.createLog = async () => undefined;

        try {
            const credentials = await service.rotateClientSecret("existing-platform-id");
            assert.equal(credentials.clientId, "client-id");
            assert.notEqual(credentials.clientSecret, hash);
            await assert.rejects(() => service.renewPlatformTokenWithClientSecret({ ...credentials, clientSecret: secret }), { status: 401 });
            assert.equal(current, expired);
            const token = await service.renewPlatformTokenWithClientSecret(credentials);
            assert.equal(jwt.verify(token, process.env.TOKEN_SECRET).platformName, "BOS Vosges");
            assert.equal(await service.renewPlatformTokenWithClientSecret(credentials), token);
            status = "not connected";
            await assert.rejects(() => service.renewPlatformTokenWithClientSecret(credentials), { status: 401 });
            assert.deepEqual(updates, ["clientSecret", "TokenBosAdmin"]);
        } finally {
            service.getPlatformByClientId = originalLookup;
            service.getPlatformsNodes = originalPlatformLookup;
            logs.createLog = originalLog;
        }
    });

    it("uses a 24-hour default and accepts any configured positive duration", () => {
        delete process.env.BOS_ADMIN_TOKEN_TTL_MINUTES;
        assert.equal(getBosAdminTokenTtlSeconds(), DEFAULT_BOS_ADMIN_TOKEN_TTL_MINUTES * 60);

        process.env.BOS_ADMIN_TOKEN_TTL_MINUTES = "525960000";
        assert.equal(getBosAdminTokenTtlSeconds(), 525960000 * 60);

        process.env.BOS_ADMIN_TOKEN_TTL_MINUTES = "invalid";
        assert.equal(getBosAdminTokenTtlSeconds(), DEFAULT_BOS_ADMIN_TOKEN_TTL_MINUTES * 60);

        process.env.BOS_ADMIN_TOKEN_TTL_MINUTES = "0";
        assert.equal(getBosAdminTokenTtlSeconds(), DEFAULT_BOS_ADMIN_TOKEN_TTL_MINUTES * 60);
    });

    it("rejects legacy 50-year credentials even if their JWT has not expired", () => {
        process.env.BOS_ADMIN_TOKEN_TTL_MINUTES = "60";
        const now = 2_000_000;

        assert.equal(hasValidBosAdminTokenLifetime({ iat: now - 60, exp: now + 50 * 365 * 24 * 60 * 60 }, now), false);
        assert.equal(hasValidBosAdminTokenLifetime({ iat: now - 60, exp: now + 3540 }, now), true);
    });

    it("revokes stored overlong credentials during initialization", async () => {
        process.env.BOS_ADMIN_TOKEN_TTL_MINUTES = "60";
        const service = PlatformService.getInstance();
        const originalGetPlatformsNodes = service.getPlatformsNodes;
        const now = Math.floor(Date.now() / 1000);
        const legacyToken = jwt.sign({ actor: "platform", iat: now - 60 }, process.env.TOKEN_SECRET, { expiresIn: "50y" });
        let storedToken = legacyToken;
        const platform = {
            info: {
                TokenBosAdmin: {
                    get: () => storedToken,
                    set: (value) => { storedToken = value; },
                },
            },
        };
        service.getPlatformsNodes = async () => [platform];

        try {
            assert.equal(await service.revokeOverlongBosAdminTokens(), 1);
            assert.equal(storedToken, "");
        } finally {
            service.getPlatformsNodes = originalGetPlatformsNodes;
        }
    });

    it("rejects and clears an overlong stored credential on use", async () => {
        process.env.BOS_ADMIN_TOKEN_TTL_MINUTES = "60";
        const platformService = PlatformService.getInstance();
        const tokenService = TokensService.getInstance();
        const originalGetPlatformsNodes = platformService.getPlatformsNodes;
        const legacyToken = jwt.sign({ actor: "platform" }, process.env.TOKEN_SECRET, { expiresIn: "50y" });
        let storedToken = legacyToken;
        platformService.getPlatformsNodes = async () => [{
            getName: () => ({ get: () => "BOS Vosges" }),
            info: {
                TokenBosAdmin: {
                    get: () => storedToken,
                    set: (value) => { storedToken = value; },
                },
            },
        }];

        try {
            await assert.rejects(() => tokenService.checkIfItsPlatformToken(legacyToken), (error) => error.message === "INVALID_TOKEN" && error.status === 401);
            assert.equal(storedToken, "");
        } finally {
            platformService.getPlatformsNodes = originalGetPlatformsNodes;
        }
    });

    it("rejects authentication but preserves a credential that is still renewable", async () => {
        process.env.BOS_ADMIN_TOKEN_TTL_MINUTES = "60";
        process.env.BOS_ADMIN_TOKEN_RENEWAL_GRACE_MINUTES = "10";
        const platformService = PlatformService.getInstance();
        const originalGetPlatformsNodes = platformService.getPlatformsNodes;
        const iat = Math.floor(Date.now() / 1000) - 3601;
        const claims = { actor: "platform", platformName: "BOS Vosges", iat };
        const token = jwt.sign(claims, process.env.TOKEN_SECRET, { expiresIn: "60m" });
        let storedToken = token;
        platformService.getPlatformsNodes = async () => [{
            getName: () => ({ get: () => "BOS Vosges" }),
            info: { TokenBosAdmin: { get: () => storedToken, set: (value) => { storedToken = value; } } },
        }];

        try {
            await assert.rejects(() => TokensService.getInstance().checkIfItsPlatformToken(token, jwt.decode(token)), { message: "INVALID_TOKEN", status: 401 });
            assert.equal(storedToken, token);
        } finally {
            platformService.getPlatformsNodes = originalGetPlatformsNodes;
        }
    });
});
