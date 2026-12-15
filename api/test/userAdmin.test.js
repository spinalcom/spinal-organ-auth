const assert = require("assert").strict;
const bcrypt = require("bcrypt");
const { validateUserCreationPayload } = require("../src/routes/authUser/userPayloadValidation");
const { UserService } = require("../src/routes/authUser/userService");
const { TokensService } = require("../src/routes/tokens/tokenService");
const { LogsService } = require("../src/routes/logs/logService");

// a user node whose attributes can be read, changed and added like the hub models
function userNode(id, attributes) {
    const values = { ...attributes };
    const info = {
        get: () => ({ ...values }),
        add_attr: (key, value) => {
            values[key] = value;
            info[key] = { get: () => values[key], set: (next) => (values[key] = next) };
        },
    };
    for (const key of Object.keys(values)) info[key] = { get: () => values[key], set: (next) => (values[key] = next) };
    return { getId: () => ({ get: () => id }), getName: () => ({ get: () => values.userName }), getType: () => ({ get: () => "AuthServiceUser" }), info, values };
}

describe("administrator users", () => {
    const service = UserService.getInstance();
    const originals = {};
    let nodes;
    let createdTokens;

    beforeEach(async () => {
        const hash = await bcrypt.hash("Temporary#Pass123", 4);
        nodes = [
            userNode("auth-admin-id", { userName: "authAdmin", userType: "authAdmin", password: hash, mustChangePassword: false }),
            userNode("bob-id", { userName: "bob", userType: "Super User", password: hash, mustChangePassword: true }),
            userNode("alice-id", { userName: "alice", userType: "Simple User", password: hash, mustChangePassword: false }),
        ];
        createdTokens = [];
        Object.assign(originals, {
            getUserNodes: service.getUserNodes,
            getUserTokenResponse: service._getUserTokenResponse,
            createToken: TokensService.getInstance().createToken,
            createLog: LogsService.getInstance().createLog,
        });
        service.getUserNodes = async () => nodes;
        service._getUserTokenResponse = (tokenNode) => tokenNode;
        TokensService.getInstance().createToken = async (user, tokenData, platformList, actor, scopes) => {
            const token = { tokenData, platformList, scopes };
            createdTokens.push(token);
            return token;
        };
        LogsService.getInstance().createLog = async () => undefined;
    });

    afterEach(() => {
        service.getUserNodes = originals.getUserNodes;
        service._getUserTokenResponse = originals.getUserTokenResponse;
        TokensService.getInstance().createToken = originals.createToken;
        LogsService.getInstance().createLog = originals.createLog;
    });

    it("accepts the Admin label of the client as Super User, without profiles", () => {
        const result = validateUserCreationPayload({ userName: "bob", userType: "Admin" });
        assert.equal(result.userType, "Super User");
        assert.deepEqual(result.platformList, []);
    });

    it("gives an administrator no platform", async () => {
        assert.deepEqual(await service.getUserPlatformList(nodes[1]), []);
    });

    it("refuses an administrator on the platform login and a simple user on the Auth login", async () => {
        assert.equal(await service.getUserByCredentials("bob", "Temporary#Pass123", false), null);
        assert.equal(await service.getUserByCredentials("alice", "Temporary#Pass123", true), null);
        assert.equal((await service.getUserByCredentials("bob", "Temporary#Pass123", true)).values.userName, "bob");
        assert.equal((await service.getUserByCredentials("alice", "Temporary#Pass123", false)).values.userName, "alice");
    });

    it("asks an administrator with a temporary password for a new one before any token", async () => {
        await assert.rejects(service.loginAuthAdmin({ userName: "bob", password: "Temporary#Pass123" }), /PASSWORD_CHANGE_REQUIRED/);
        await assert.rejects(service.loginAuthAdmin({ userName: "bob", password: "Temporary#Pass123", newPassword: "Temporary#Pass123" }), /PASSWORD_REUSED/);
        assert.equal(createdTokens.length, 0);

        const session = await service.loginAuthAdmin({ userName: "bob", password: "Temporary#Pass123", newPassword: "Chosen#Password456" });
        assert.deepEqual(session.scopes, ["authAdmin"]);
        assert.deepEqual(session.platformList, []);
        assert.equal(session.tokenData.isAuthAdmin, true);
        assert.equal("password" in session.tokenData, false);
        assert.equal(nodes[1].values.mustChangePassword, false);
        assert.equal(await bcrypt.compare("Chosen#Password456", nodes[1].values.password), true);
    });

    it("keeps the usual Auth login of authAdmin", async () => {
        const session = await service.loginAuthAdmin({ userName: "authAdmin", password: "Temporary#Pass123" });
        assert.deepEqual(session.scopes, ["authAdmin"]);
    });
});
