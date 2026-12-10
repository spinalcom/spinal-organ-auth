const assert = require("assert").strict;
const jwt = require("jsonwebtoken");
const { getScope } = require("../src/SSO/oauth/utils");
const { LogsService } = require("../src/routes/logs/logService");
const { RefreshTokenService } = require("../src/routes/tokens/refreshTokenService");
const { TokensService } = require("../src/routes/tokens/tokenService");
const { UserService } = require("../src/routes/authUser/userService");
const { getPasswordChangeScopes, SCOPES } = require("../src/scopes");
const { PASSWORD_CHANGE_TOKEN_TTL_MINUTES } = require("../src/security/tokenLifetime");

const scalar = (value) => ({ get: () => value });

describe("mandatory password change sessions", () => {
    const tokenService = TokensService.getInstance();
    const userService = UserService.getInstance();
    const logsService = LogsService.getInstance();
    const refreshTokenService = RefreshTokenService.getInstance();
    const originalTokenSecret = process.env.TOKEN_SECRET;

    afterEach(() => {
        if (originalTokenSecret === undefined) delete process.env.TOKEN_SECRET;
        else process.env.TOKEN_SECRET = originalTokenSecret;
    });

    it("only grants password-change and session-management scopes", () => {
        assert.deepEqual(getPasswordChangeScopes(), [
            SCOPES.selfPasswordUpdate,
            SCOPES.sessionRead,
            SCOPES.sessionLogout,
        ]);
    });

    it("issues a short-lived token when a password change is mandatory", () => {
        process.env.TOKEN_SECRET = "mandatory-password-change-test-secret";
        const token = tokenService.generateToken({ userId: "user-1", mustChangePassword: true }, "user");
        const decoded = jwt.verify(token, process.env.TOKEN_SECRET);

        assert.equal(decoded.exp - decoded.iat, PASSWORD_CHANGE_TOKEN_TTL_MINUTES * 60);
        assert.equal(decoded.mustChangePassword, true);
    });

    it("restricts scopes returned by the OAuth password flow", async () => {
        const originalGetUserNodes = userService.getUserNodes;
        userService.getUserNodes = async () => [{
            getId: () => scalar("user-1"),
            info: {
                mustChangePassword: scalar(true),
                scope: scalar([SCOPES.usersRead]),
            },
        }];

        try {
            assert.deepEqual(await getScope("user", { id: "user-1" }, { id: "client-1" }), getPasswordChangeScopes());
        } finally {
            userService.getUserNodes = originalGetUserNodes;
        }
    });

    it("uses restricted scopes for a local login", async () => {
        const originals = {
            getUserByCredentials: userService.getUserByCredentials,
            getUserPlatformList: userService.getUserPlatformList,
            generateTokenData: userService._generateTokenData,
            getUserTokenResponse: userService._getUserTokenResponse,
            createToken: tokenService.createToken,
            createLog: logsService.createLog,
        };
        const user = {
            getId: () => scalar("user-1"),
            getName: () => scalar("alice"),
            info: {
                userName: scalar("alice"),
                mustChangePassword: scalar(true),
            },
        };
        let issuedScopes;
        let issuedData;
        userService.getUserByCredentials = async () => user;
        userService.getUserPlatformList = async () => [{ platformId: "platform-1" }];
        userService._generateTokenData = async () => ({ userId: "user-1", mustChangePassword: true });
        userService._getUserTokenResponse = () => ({ token: "restricted-token" });
        tokenService.createToken = async (_user, tokenData, _platforms, _actor, scopes) => {
            issuedData = tokenData;
            issuedScopes = scopes;
            return {};
        };
        logsService.createLog = async () => undefined;

        try {
            await userService.login({ userName: "alice", password: "temporary" }, "platform-1");
            assert.deepEqual(issuedScopes, getPasswordChangeScopes());
            assert.equal(issuedData.mustChangePassword, true);
        } finally {
            userService.getUserByCredentials = originals.getUserByCredentials;
            userService.getUserPlatformList = originals.getUserPlatformList;
            userService._generateTokenData = originals.generateTokenData;
            userService._getUserTokenResponse = originals.getUserTokenResponse;
            tokenService.createToken = originals.createToken;
            logsService.createLog = originals.createLog;
        }
    });

    it("revokes access and refresh tokens for the affected user", async () => {
        const originals = {
            getUserTokens: tokenService._getUserTokensNode,
            removeToken: tokenService.removeToken,
            revokeRefresh: refreshTokenService.revokeUserRefreshTokens,
        };
        const removed = [];
        tokenService._getUserTokensNode = async () => [
            { info: { userId: scalar("user-1") } },
            { info: { userId: scalar("user-2") } },
        ];
        tokenService.removeToken = async (token) => {
            removed.push(token);
            return true;
        };
        refreshTokenService.revokeUserRefreshTokens = async (userId) => userId === "user-1" ? 2 : 0;

        try {
            assert.equal(await tokenService.revokeUserTokens("user-1"), 3);
            assert.equal(removed.length, 1);
            assert.equal(removed[0].info.userId.get(), "user-1");
        } finally {
            tokenService._getUserTokensNode = originals.getUserTokens;
            tokenService.removeToken = originals.removeToken;
            refreshTokenService.revokeUserRefreshTokens = originals.revokeRefresh;
        }
    });

	it("revokes access and refresh tokens for the affected application", async () => {
		const originals = {
			getApplicationTokens: tokenService._getApplicationTokensNode,
			removeToken: tokenService.removeToken,
			revokeRefresh: refreshTokenService.revokeUserRefreshTokens,
		};
		const removed = [];
		tokenService._getApplicationTokensNode = async () => [
			{ info: { applicationId: scalar("application-1") } },
			{ info: { applicationId: scalar("application-2") } },
		];
		tokenService.removeToken = async (token) => {
			removed.push(token);
			return true;
		};
		refreshTokenService.revokeUserRefreshTokens = async (actorId) => actorId === "application-1" ? 2 : 0;

		try {
			assert.equal(await tokenService.revokeApplicationTokens("application-1"), 3);
			assert.equal(removed.length, 1);
			assert.equal(removed[0].info.applicationId.get(), "application-1");
		} finally {
			tokenService._getApplicationTokensNode = originals.getApplicationTokens;
			tokenService.removeToken = originals.removeToken;
			refreshTokenService.revokeUserRefreshTokens = originals.revokeRefresh;
		}
	});
});
