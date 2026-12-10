const assert = require("assert").strict;
const { expressAuthentication, getToken } = require("../src/security");
const { TokensService } = require("../src/routes/tokens/tokenService");
const { AUTH_COOKIE_NAME } = require("../src/security/authCookie");
const { SCOPES } = require("../src/constant");

function createRequest(token) {
    return {
        headers: { authorization: `Bearer ${token}` },
        body: {},
        query: {},
    };
}

describe("expressAuthentication scope checks", () => {
    let originalDecodeToken;
    let originalGetTokenInfo;
    let originalEnforceTokenLifetime;
    let originalCheckIfItsPlatformToken;
    const tokenService = TokensService.getInstance();

    before(() => {
        originalDecodeToken = tokenService.decodeToken;
        originalGetTokenInfo = tokenService.getTokenInfo;
        originalEnforceTokenLifetime = tokenService.enforceTokenLifetime;
        originalCheckIfItsPlatformToken = tokenService.checkIfItsPlatformToken;
    });

    function mockStoredToken(tokenInfo, decoded = { userId: "user-1" }) {
        tokenService.decodeToken = async () => {
            if (tokenInfo.accessTokenExpiresAt < new Date()) throw new Error("jwt expired");
            return decoded;
        };
        tokenService.getTokenInfo = async () => tokenInfo;
        tokenService.enforceTokenLifetime = async () => undefined;
        tokenService.checkIfItsPlatformToken = async () => null;
    }

    describe("getToken cookie authentication", () => {
        const originalCorsOrigins = process.env.CORS_ORIGINS;

        after(() => {
            if (originalCorsOrigins === undefined) delete process.env.CORS_ORIGINS;
            else process.env.CORS_ORIGINS = originalCorsOrigins;
        });

        it("reads the HttpOnly token cookie for a configured client origin", () => {
            process.env.CORS_ORIGINS = "https://client.example.com";

            assert.equal(
                getToken({
                    headers: {
                        origin: "https://client.example.com",
                        cookie: `theme=dark; ${AUTH_COOKIE_NAME}=jwt-token`,
                    },
                    body: {},
                    query: {},
                }),
                "jwt-token"
            );
        });

        it("reads the token cookie for a same-origin request without an Origin header", () => {
            assert.equal(
                getToken({
                    headers: { cookie: `${AUTH_COOKIE_NAME}=jwt-token` },
                    body: {},
                    query: {},
                }),
                "jwt-token"
            );
        });

        it("reads the token cookie for an explicit same-origin request", () => {
            delete process.env.CORS_ORIGINS;
            assert.equal(
                getToken({
                    protocol: "https",
                    get: (name) => name === "host" ? "auth.example.com" : undefined,
                    headers: {
                        origin: "https://auth.example.com",
                        host: "auth.example.com",
                        cookie: `${AUTH_COOKIE_NAME}=jwt-token`,
                    },
                    body: {},
                    query: {},
                }),
                "jwt-token"
            );
        });

        it("does not use a token cookie for an unconfigured origin", () => {
            process.env.CORS_ORIGINS = "https://client.example.com";

            assert.equal(
                getToken({
                    headers: {
                        origin: "https://untrusted.example.com",
                        cookie: `${AUTH_COOKIE_NAME}=jwt-token`,
                    },
                    body: {},
                    query: {},
                }),
                undefined
            );
        });

        it("does not accept an authentication token from the URL query", () => {
            assert.equal(
                getToken({
                    headers: {},
                    body: {},
                    query: { token: "leaked-query-token" },
                }),
                undefined,
            );
        });
    });

    afterEach(() => {
        tokenService.decodeToken = originalDecodeToken;
        tokenService.getTokenInfo = originalGetTokenInfo;
        tokenService.enforceTokenLifetime = originalEnforceTokenLifetime;
        tokenService.checkIfItsPlatformToken = originalCheckIfItsPlatformToken;
    });

    it("allows superAdmin regardless of required scope", async () => {
        const tokenInfo = {
            accessToken: "admin-token",
            accessTokenExpiresAt: new Date(Date.now() + 60_000),
            scope: [SCOPES.authAdmin],
            client: {},
            user: {},
        };

        mockStoredToken(tokenInfo, { userId: "admin-id", isAuthAdmin: true });

        const result = await expressAuthentication(createRequest("admin-token"), "jwt", [SCOPES.usersDelete]);
        assert.equal(result, tokenInfo);
    });

    it("allows normal user when one required scope is granted", async () => {
        const tokenInfo = {
            accessToken: "user-token",
            accessTokenExpiresAt: new Date(Date.now() + 60_000),
            scope: [SCOPES.selfRead],
            client: {},
            user: {},
        };

        mockStoredToken(tokenInfo);

        const result = await expressAuthentication(createRequest("user-token"), "jwt", [SCOPES.selfRead, SCOPES.usersRead]);
        assert.equal(result, tokenInfo);
    });

    it("rejects normal user when required scope is missing", async () => {
        const tokenInfo = {
            accessToken: "user-token",
            accessTokenExpiresAt: new Date(Date.now() + 60_000),
            scope: [SCOPES.selfRead],
            client: {},
            user: {},
        };

        mockStoredToken(tokenInfo);

        await assert.rejects(
            () => expressAuthentication(createRequest("user-token"), "jwt", [SCOPES.usersDelete]),
            (error) => {
                assert.equal(error.code, 401);
                assert.match(error.message, /Insufficient scope/i);
                return true;
            },
        );
    });

    for (const requiredScope of [SCOPES.usersAdminRead, SCOPES.codesCreate]) {
        it(`rejects a standard user without ${requiredScope}`, async () => {
            const tokenInfo = {
                accessToken: "user-token",
                accessTokenExpiresAt: new Date(Date.now() + 60_000),
                scope: [SCOPES.selfRead, SCOPES.selfUpdate, SCOPES.selfPasswordUpdate],
                userId: "user-1",
            };
            mockStoredToken(tokenInfo);

            await assert.rejects(
                () => expressAuthentication(createRequest("user-token"), "jwt", [SCOPES.authAdmin, requiredScope]),
                /Insufficient scope/i,
            );
        });
    }

    it("enforces ownership when access is granted through a self scope", async () => {
        const tokenInfo = {
            accessToken: "user-token",
            accessTokenExpiresAt: new Date(Date.now() + 60_000),
            scope: [SCOPES.selfRead],
            userId: "user-1",
        };
        mockStoredToken(tokenInfo);
        const request = createRequest("user-token");
        request.params = { userId: "user-2" };

        await assert.rejects(
            () => expressAuthentication(request, "jwt", [SCOPES.usersRead, SCOPES.selfRead]),
            /Self scope violation/i,
        );
    });

    it("allows a user to verify their own token", async () => {
        const tokenInfo = {
            accessToken: "user-token",
            accessTokenExpiresAt: new Date(Date.now() + 60_000),
            scope: [SCOPES.selfRead],
            userId: "user-1",
        };
        mockStoredToken(tokenInfo);
        const request = {
            headers: {},
            body: { tokenParam: "user-token" },
            query: {},
        };

        const result = await expressAuthentication(request, "jwt", [
            SCOPES.authAdmin,
            SCOPES.tokensVerify,
            SCOPES.selfRead,
            SCOPES.selfPasswordUpdate,
            SCOPES.applicationsSelfRead,
        ]);

        assert.equal(result, tokenInfo);
    });

    it("does not allow a self scope to verify another token", async () => {
        const tokenInfo = {
            accessToken: "user-token",
            accessTokenExpiresAt: new Date(Date.now() + 60_000),
            scope: [SCOPES.selfRead],
            userId: "user-1",
        };
        mockStoredToken(tokenInfo);
        const request = createRequest("user-token");
        request.body = { tokenParam: "another-user-token" };

        await assert.rejects(
            () => expressAuthentication(request, "jwt", [SCOPES.authAdmin, SCOPES.tokensVerify, SCOPES.selfRead]),
            /Self scope violation: token mismatch/i,
        );
    });

    it("allows a session to revoke only its own token", async () => {
        const tokenInfo = {
            accessToken: "user-token",
            accessTokenExpiresAt: new Date(Date.now() + 60_000),
            scope: [SCOPES.sessionLogout],
            userId: "user-1",
        };
        mockStoredToken(tokenInfo);

        const ownRequest = createRequest("user-token");
        ownRequest.body = { token: "user-token" };
        assert.equal(
            await expressAuthentication(ownRequest, "jwt", [SCOPES.authAdmin, SCOPES.tokensRevoke, SCOPES.sessionLogout]),
            tokenInfo,
        );

        const otherRequest = createRequest("user-token");
        otherRequest.body = { token: "another-user-token" };
        await assert.rejects(
            () => expressAuthentication(otherRequest, "jwt", [SCOPES.authAdmin, SCOPES.tokensRevoke, SCOPES.sessionLogout]),
            /Self scope violation: token mismatch/i,
        );
    });

    it("allows object access through a non-self administrative scope", async () => {
        const tokenInfo = {
            accessToken: "manager-token",
            accessTokenExpiresAt: new Date(Date.now() + 60_000),
            scope: [SCOPES.usersRead, SCOPES.selfRead],
            userId: "manager-1",
        };
        mockStoredToken(tokenInfo, { userId: "manager-1" });
        const request = createRequest("manager-token");
        request.params = { userId: "user-2" };

        const result = await expressAuthentication(request, "jwt", [SCOPES.usersRead, SCOPES.selfRead]);
        assert.equal(result, tokenInfo);
    });

    it("does not let a platform token bypass scoped routes", async () => {
        tokenService.decodeToken = async () => ({ platformName: "platform-1" });
        tokenService.getTokenInfo = async () => undefined;
        tokenService.checkIfItsPlatformToken = async () => ({
            getId: () => ({ get: () => "platform-1" }),
            info: {},
        });

        await assert.rejects(
            () => expressAuthentication(createRequest("platform-token"), "jwt", [SCOPES.usersRead]),
            /Insufficient scope/i,
        );
    });

    it("does not grant session scopes implicitly to a platform token", async () => {
        tokenService.decodeToken = async () => ({ platformName: "platform-1" });
        tokenService.getTokenInfo = async () => undefined;
        tokenService.checkIfItsPlatformToken = async () => ({
            getId: () => ({ get: () => "platform-1" }),
            info: {},
        });

        await assert.rejects(
            () => expressAuthentication(createRequest("platform-token"), "jwt", [SCOPES.sessionRead]),
            /Insufficient scope/i,
        );
    });

	it("allows a platform token only for its explicitly assigned service scope", async () => {
		tokenService.decodeToken = async () => ({ platformName: "platform-1" });
		tokenService.getTokenInfo = async () => undefined;
		tokenService.checkIfItsPlatformToken = async () => ({
			getId: () => ({ get: () => "platform-1" }),
			info: { scope: { get: () => [SCOPES.tokensVerify] } },
		});

		const result = await expressAuthentication(createRequest("platform-token"), "jwt", [SCOPES.authAdmin, SCOPES.tokensVerify]);
		assert.equal(result.platformId, "platform-1");
		assert.deepEqual(result.scope, [SCOPES.tokensVerify]);

		await assert.rejects(
			() => expressAuthentication(createRequest("platform-token"), "jwt", [SCOPES.usersRead]),
			/Insufficient scope/i,
		);
	});

    it("allows application token with space-delimited scope string", async () => {
        const tokenInfo = {
            accessToken: "app-token",
            accessTokenExpiresAt: new Date(Date.now() + 60_000),
            scope: `${SCOPES.applicationsRead} ${SCOPES.tokensRead}`,
            client: { id: "app-1" },
            user: { id: "app-1" },
        };

        mockStoredToken(tokenInfo, { applicationId: "app-1" });

        const result = await expressAuthentication(createRequest("app-token"), "jwt", [SCOPES.tokensRead]);
        assert.equal(result, tokenInfo);
    });

    it("rejects expired token even when scope is valid", async () => {
        const tokenInfo = {
            accessToken: "expired-user-token",
            accessTokenExpiresAt: new Date(Date.now() - 1_000),
            scope: [SCOPES.selfRead],
            client: {},
            user: {},
        };

        mockStoredToken(tokenInfo);

        await assert.rejects(
            () => expressAuthentication(createRequest("expired-user-token"), "jwt", [SCOPES.selfRead]),
            (error) => {
                assert.equal(error.code, 401);
                assert.match(error.message, /expired/i);
                return true;
            },
        );
    });
});
