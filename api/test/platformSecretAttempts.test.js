const assert = require("assert").strict;
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const { PlatformService } = require("../src/routes/platform/platformServices");
const { LogsService } = require("../src/routes/logs/logService");
const { PlatformSecretAttempts, getPlatformSecretSecurityConfig } = require("../src/security/platformSecretAttempts");

describe("platform client secret attempts", () => {
    const config = () => ({ maxAttempts: 3, lockDurationMs: 60_000 });

    it("locks a client id from one IP after the maximum number of failures, then unlocks it", () => {
        const attempts = new PlatformSecretAttempts(config);
        const now = 1_000_000;
        for (let i = 0; i < 2; i += 1) attempts.registerFailure("client", "1.1.1.1", now);
        assert.equal(attempts.retryAfterSeconds("client", "1.1.1.1", now), 0);
        attempts.registerFailure("client", "1.1.1.1", now);
        assert.equal(attempts.retryAfterSeconds("client", "1.1.1.1", now), 60);
        assert.equal(attempts.retryAfterSeconds("client", "1.1.1.1", now + 60_000), 0);
    });

    it("does not lock the same client id from another IP", () => {
        const attempts = new PlatformSecretAttempts(config);
        for (let i = 0; i < 3; i += 1) attempts.registerFailure("client", "6.6.6.6");
        assert.ok(attempts.retryAfterSeconds("client", "6.6.6.6") > 0);
        assert.equal(attempts.retryAfterSeconds("client", "10.0.0.1"), 0);
    });

    it("locks an IP that tries many client ids", () => {
        const attempts = new PlatformSecretAttempts(config);
        for (let i = 0; i < 15; i += 1) attempts.registerFailure(`client-${i}`, "6.6.6.6");
        assert.ok(attempts.retryAfterSeconds("never-tried", "6.6.6.6") > 0);
        assert.equal(attempts.retryAfterSeconds("never-tried", "10.0.0.1"), 0);
    });

    it("a valid secret clears the failures of that client id from that IP", () => {
        const attempts = new PlatformSecretAttempts(config);
        for (let i = 0; i < 2; i += 1) attempts.registerFailure("client", "1.1.1.1");
        attempts.registerSuccess("client", "1.1.1.1");
        for (let i = 0; i < 2; i += 1) attempts.registerFailure("client", "1.1.1.1");
        assert.equal(attempts.retryAfterSeconds("client", "1.1.1.1"), 0);
    });

    it("reads its limits from the environment, with safe defaults", () => {
        assert.deepEqual(getPlatformSecretSecurityConfig({}), { maxAttempts: 10, lockDurationMs: 15 * 60_000 });
        assert.deepEqual(getPlatformSecretSecurityConfig({ PLATFORM_SECRET_MAX_ATTEMPTS: "4", PLATFORM_SECRET_LOCK_DURATION_MINUTES: "2" }), { maxAttempts: 4, lockDurationMs: 120_000 });
        assert.deepEqual(getPlatformSecretSecurityConfig({ PLATFORM_SECRET_MAX_ATTEMPTS: "-1" }).maxAttempts, 10);
    });

    describe("renewPlatformTokenWithClientSecret", () => {
        const service = PlatformService.getInstance();
        const logs = LogsService.getInstance();
        const secret = "test-platform-client-secret";
        let originalLookup, originalLog, originalAttempts, originalTokenSecret, logged, platform;

        beforeEach(async () => {
            originalLookup = service.getPlatformByClientId;
            originalLog = logs.createLog;
            originalAttempts = service.platformSecretAttempts;
            originalTokenSecret = process.env.TOKEN_SECRET;
            process.env.TOKEN_SECRET = "platform-secret-attempts-test";
            service.platformSecretAttempts = new PlatformSecretAttempts(config);
            logged = [];
            logs.createLog = async (...args) => { logged.push(args); };
            const hash = await bcrypt.hash(secret, 4);
            let current = "";
            platform = {
                getName: () => ({ get: () => "BOS Vosges" }),
                info: {
                    statusPlatform: { get: () => "connected" },
                    clientSecret: { get: () => hash },
                    TokenBosAdmin: { get: () => current },
                    mod_attr: (_key, value) => { current = value; },
                },
            };
            service.getPlatformByClientId = async (id) => (id === "client-id" ? platform : undefined);
        });

        afterEach(() => {
            service.getPlatformByClientId = originalLookup;
            logs.createLog = originalLog;
            service.platformSecretAttempts = originalAttempts;
            if (originalTokenSecret === undefined) delete process.env.TOKEN_SECRET;
            else process.env.TOKEN_SECRET = originalTokenSecret;
        });

        it("logs each refused secret without the secret, and answers 429 once locked", async () => {
            for (let i = 0; i < 3; i += 1) {
                await assert.rejects(() => service.renewPlatformTokenWithClientSecret({ clientId: "client-id", clientSecret: "wrong" }, "6.6.6.6"), { status: 401 });
            }
            assert.equal(logged.length, 3);
            assert.equal(logged[0][0], platform);
            assert.doesNotMatch(JSON.stringify(logged), /wrong/);

            // even the right secret is refused while locked, without a new log
            await assert.rejects(() => service.renewPlatformTokenWithClientSecret({ clientId: "client-id", clientSecret: secret }, "6.6.6.6"), (error) => error.status === 429 && error.retryAfter > 0);
            assert.equal(logged.length, 3);

            // the real BOS on another IP still gets its token
            const token = await service.renewPlatformTokenWithClientSecret({ clientId: "client-id", clientSecret: secret }, "10.0.0.1");
            assert.equal(jwt.verify(token, process.env.TOKEN_SECRET).platformName, "BOS Vosges");
        });

        it("refuses an unknown client id with a bcrypt comparison and a log", async () => {
            const compare = bcrypt.compare;
            let comparisons = 0;
            bcrypt.compare = (...args) => { comparisons += 1; return compare.apply(bcrypt, args); };
            try {
                await assert.rejects(() => service.renewPlatformTokenWithClientSecret({ clientId: "unknown", clientSecret: secret }, "1.1.1.1"), { status: 401 });
            } finally {
                bcrypt.compare = compare;
            }
            assert.equal(comparisons, 1);
            assert.equal(logged.length, 1);
            assert.equal(logged[0][0], undefined);
        });

        it("still refuses a log failure as 401, not 500", async () => {
            logs.createLog = async () => { throw new Error("Logs context not found"); };
            const error = console.error;
            console.error = () => {};
            try {
                await assert.rejects(() => service.renewPlatformTokenWithClientSecret({ clientId: "client-id", clientSecret: "wrong" }, "1.1.1.1"), { status: 401 });
            } finally {
                console.error = error;
            }
        });
    });
});
