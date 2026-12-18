const assert = require("assert").strict;
const bcrypt = require("bcrypt");
const { validateUserCreationPayload } = require("../src/routes/authUser/userPayloadValidation");
const { UserService } = require("../src/routes/authUser/userService");
const { TokensService } = require("../src/routes/tokens/tokenService");
const { LogsService } = require("../src/routes/logs/logService");
const { getPasswordChangeScopes } = require("../src/scopes");

// a user node whose attributes can be read, changed and added like the hub models
function userNode(id, attributes) {
    const values = { ...attributes };
    const info = {
        get: () => ({ ...values }),
        add_attr: (key, value) => {
            if (key && typeof key === "object") return Object.entries(key).forEach(([name, next]) => info.add_attr(name, next));
            values[key] = value;
            info[key] = { get: () => values[key], set: (next) => (values[key] = next) };
        },
    };
    for (const key of Object.keys(values)) info[key] = { get: () => values[key], set: (next) => (values[key] = next) };
    return { getId: () => ({ get: () => id }), getName: () => ({ get: () => values.userName }), getType: () => ({ get: () => "AuthServiceUser" }), getChildren: async () => [], info, values };
}

describe("optional password change at first sign-in", () => {
    const service = UserService.getInstance();
    const tokens = TokensService.getInstance();
    const logs = LogsService.getInstance();
    const originals = {};
    let nodes;
    let revoked;
    let issuedScopes;

    beforeEach(() => {
        nodes = [];
        revoked = [];
        issuedScopes = undefined;
        Object.assign(originals, {
            getUserNodes: service.getUserNodes,
            getUserListContext: service.getUserListContext,
            getUserPlatforms: service._getUserPlatforms,
            getUserPlatformList: service.getUserPlatformList,
            generateTokenData: service._generateTokenData,
            getUserTokenResponse: service._getUserTokenResponse,
            formatUser: service._formatUser,
            createToken: tokens.createToken,
            revokeUserTokens: tokens.revokeUserTokens,
            createLog: logs.createLog,
        });
        service.getUserNodes = async (userName) => (userName ? nodes.filter((node) => node.values.userName === userName) : nodes);
        service.getUserListContext = async () => ({
            addChildInContext: async (node) => {
                const created = userNode("new-id", node.info.get());
                nodes.push(created);
                return created;
            },
        });
        service._getUserPlatforms = async () => [];
        service.getUserPlatformList = async () => [{ platformId: "platform-1" }];
        service._generateTokenData = async () => ({});
        service._getUserTokenResponse = (token) => token;
        service._formatUser = (node) => ({ userName: node.info.userName?.get(), mustChangePassword: node.info.mustChangePassword?.get() });
        tokens.createToken = async (user, data, platforms, actor, scopes) => {
            issuedScopes = scopes;
            return {};
        };
        tokens.revokeUserTokens = async (userId) => revoked.push(userId);
        logs.createLog = async () => undefined;
    });

    afterEach(() => {
        service.getUserNodes = originals.getUserNodes;
        service.getUserListContext = originals.getUserListContext;
        service._getUserPlatforms = originals.getUserPlatforms;
        service.getUserPlatformList = originals.getUserPlatformList;
        service._generateTokenData = originals.generateTokenData;
        service._getUserTokenResponse = originals.getUserTokenResponse;
        service._formatUser = originals.formatUser;
        tokens.createToken = originals.createToken;
        tokens.revokeUserTokens = originals.revokeUserTokens;
        logs.createLog = originals.createLog;
    });

    it("requires the change by default and accepts only a boolean", () => {
        assert.equal(validateUserCreationPayload({ userName: "alice" }).mustChangePassword, true);
        assert.equal(validateUserCreationPayload({ userName: "alice", mustChangePassword: false }).mustChangePassword, false);
        assert.throws(() => validateUserCreationPayload({ userName: "alice", mustChangePassword: "no" }), /INVALID_MUST_CHANGE_PASSWORD/);
    });

    it("creates a user who keeps the generated password and signs in with full rights", async () => {
        const created = await service.createUser({ userName: "alice", userType: "Simple User", mustChangePassword: false });
        assert.equal(created.mustChangePassword, false);
        assert.ok(created.initialPassword);
        assert.equal(nodes[0].values.mustChangePassword, false);

        nodes[0].info.password.set(await bcrypt.hash("Known#Pass12345", 4));
        await service.login({ userName: "alice", password: "Known#Pass12345" }, "platform-1");
        assert.notDeepEqual(issuedScopes, getPasswordChangeScopes());

        const forced = await service.createUser({ userName: "bob", userType: "Simple User" });
        assert.equal(forced.mustChangePassword, true);
    });

    it("lets an administrator created without the option sign in without a new password", async () => {
        await service.createUser({ userName: "carol", userType: "Super User", mustChangePassword: false });
        nodes[0].info.password.set(await bcrypt.hash("Known#Pass12345", 4));
        await service.loginAuthAdmin({ userName: "carol", password: "Known#Pass12345" });
        assert.ok(issuedScopes);
    });

    it("ends the sessions only when the change becomes required", async () => {
        nodes = [userNode("u-1", { userName: "dave", userType: "Simple User", mustChangePassword: false })];
        await service.updateUser("u-1", { mustChangePassword: true });
        assert.deepEqual(revoked, ["u-1"]);

        await service.updateUser("u-1", { mustChangePassword: true });
        assert.deepEqual(revoked, ["u-1"]);

        await service.updateUser("u-1", { mustChangePassword: false });
        assert.equal(nodes[0].values.mustChangePassword, false);
        assert.deepEqual(revoked, ["u-1"]);
    });
});
