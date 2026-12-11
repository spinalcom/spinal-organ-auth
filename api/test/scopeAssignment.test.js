const assert = require("assert").strict;
const { SCOPES } = require("../src/constant");
const { getApplicationScopes, getCodeScopes, getPlatformScopes, getSessionScopes, getUserScopes } = require("../src/scopes");
const { UserService } = require("../src/routes/authUser/userService");
const { TokensService } = require("../src/routes/tokens/tokenService");
const { readStoredJson } = require("../src/utilities/storedJson");
const { PlatformService } = require("../src/routes/platform/platformServices");

const scalar = (value) => ({ get: () => value });

describe("scope assignment", () => {
    it("defines explicit defaults for every authenticated actor", () => {
        assert.deepEqual(getSessionScopes(), [SCOPES.sessionRead, SCOPES.sessionLogout]);
        assert.ok(getUserScopes().includes(SCOPES.selfRead));
        assert.ok(getUserScopes().includes(SCOPES.sessionRead));
        assert.ok(getApplicationScopes().includes(SCOPES.applicationsSelfRead));
        assert.ok(getApplicationScopes().includes(SCOPES.sessionLogout));
        assert.deepEqual(getCodeScopes(), getSessionScopes());
		assert.deepEqual(getPlatformScopes(), [SCOPES.tokensVerify, SCOPES.tokensRevoke]);
    });

	it("non-destructively migrates platform service scopes", () => {
		let scopes = ["custom:platform"];
		const platform = {
			info: {
				scope: { get: () => scopes, set: (value) => { scopes = value; } },
			},
		};

		assert.equal(PlatformService.getInstance().ensurePlatformScopes([platform]), 1);
		assert.deepEqual(scopes, ["custom:platform", SCOPES.tokensVerify, SCOPES.tokensRevoke]);
		assert.equal(PlatformService.getInstance().ensurePlatformScopes([platform]), 0);
	});

    it("persists default scopes on every newly created local user", () => {
        const attributes = UserService.getInstance()._generateUserAttributes({
            userName: "alice",
            userType: "Simple User",
            password: "unused-in-this-unit-test",
            mustChangePassword: true,
        }, "password-hash");

        assert.deepEqual(attributes.scope, getUserScopes());
    });

    it("non-destructively migrates existing users and authAdmin", () => {
        const added = {};
        let existingScopes = ["custom:read"];
        let adminScopes = [];
        const regularWithoutScopes = {
            info: {
                userName: scalar("alice"),
                add_attr: (name, value) => { added[name] = value; },
            },
        };
        const regularWithCustomScope = {
            info: {
                userName: scalar("bob"),
                scope: { get: () => existingScopes, set: (value) => { existingScopes = value; } },
            },
        };
        const authAdmin = {
            info: {
                userName: scalar("authAdmin"),
                scope: { get: () => adminScopes, set: (value) => { adminScopes = value; } },
            },
        };

        const updated = UserService.getInstance().ensureUserScopes([regularWithoutScopes, regularWithCustomScope, authAdmin]);

        assert.equal(updated, 3);
        assert.deepEqual(added.scope, getUserScopes());
        assert.ok(existingScopes.includes("custom:read"));
        assert.ok(existingScopes.includes(SCOPES.selfRead));
        assert.deepEqual(adminScopes, [SCOPES.authAdmin]);
    });

    it("stores default scopes on application and code tokens", async () => {
        const service = TokensService.getInstance();
        const originalSecret = process.env.TOKEN_SECRET;
        const originalAddTokenToContext = service.addTokenToContext;
        process.env.TOKEN_SECRET = "scope-assignment-test-secret";
        service.addTokenToContext = async (tokenNode) => tokenNode;
        const node = {
            getName: () => scalar("actor"),
            getId: () => scalar("actor-id"),
            addChild: async () => undefined,
        };

        try {
            const applicationToken = await service.createToken(node, { applicationId: "actor-id" }, [], "application");
            const codeToken = await service.createToken(node, { codeId: "actor-id" }, [], "code");

            // stored as one JSON string, not as a list of models (see utilities/storedJson)
            assert.equal(typeof applicationToken.info.scope.get(), "string");
            assert.deepEqual(readStoredJson(applicationToken.info.scope, []), getApplicationScopes());
            assert.deepEqual(readStoredJson(codeToken.info.scope, []), getCodeScopes());
            assert.deepEqual(readStoredJson(codeToken.info.platformList, null), []);
        } finally {
            service.addTokenToContext = originalAddTokenToContext;
            if (originalSecret === undefined) delete process.env.TOKEN_SECRET;
            else process.env.TOKEN_SECRET = originalSecret;
        }
    });
});
