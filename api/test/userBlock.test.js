const assert = require("assert").strict;
const bcrypt = require("bcrypt");
const { UserService } = require("../src/routes/authUser/userService");
const { TokensService } = require("../src/routes/tokens/tokenService");
const { LogsService } = require("../src/routes/logs/logService");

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

describe("blocked users", () => {
    const service = UserService.getInstance();
    const tokens = TokensService.getInstance();
    const logs = LogsService.getInstance();
    const originals = {};
    let nodes;
    let revoked;

    beforeEach(async () => {
        const hash = await bcrypt.hash("Password#Value123", 4);
        nodes = [
            userNode("auth-admin-id", { userName: "authAdmin", userType: "authAdmin", password: hash, mustChangePassword: false }),
            userNode("bob-id", { userName: "bob", userType: "Super User", password: hash, mustChangePassword: false }),
            userNode("alice-id", { userName: "alice", userType: "Simple User", password: hash, mustChangePassword: false }),
        ];
        revoked = [];
        Object.assign(originals, { getUserNodes: service.getUserNodes, getUserPlatforms: service._getUserPlatforms, revokeUserTokens: tokens.revokeUserTokens, createLog: logs.createLog });
        service.getUserNodes = async () => nodes;
        service._getUserPlatforms = async () => [];
        tokens.revokeUserTokens = async (userId) => { revoked.push(userId); return 1; };
        logs.createLog = async () => undefined;
    });

    afterEach(() => {
        service.getUserNodes = originals.getUserNodes;
        service._getUserPlatforms = originals.getUserPlatforms;
        tokens.revokeUserTokens = originals.revokeUserTokens;
        logs.createLog = originals.createLog;
    });

    it("blocks a user, ends its sessions and refuses its sign-in until unblocked", async () => {
        const blocked = await service.setUserBlocked("alice-id", true, "bob-id");
        assert.equal(blocked.blocked, true);
        assert.deepEqual(revoked, ["alice-id"]);

        // the account is named only to the one who knows its password
        await assert.rejects(service.getUserByCredentials("alice", "Password#Value123", false, true, true), /ACCOUNT_BLOCKED/);
        assert.equal(await service.getUserByCredentials("alice", "Wrong#Password123", false, true, true), null);
        assert.equal(await service.getUserByCredentials("alice", "Password#Value123", false), null);

        const unblocked = await service.setUserBlocked("alice-id", false, "bob-id");
        assert.equal(unblocked.blocked, false);
        assert.equal((await service.getUserByCredentials("alice", "Password#Value123", false)).values.userName, "alice");
    });

    it("blocks an administrator on the Auth login", async () => {
        await service.setUserBlocked("bob-id", true, "another-admin-id");
        await assert.rejects(service.loginAuthAdmin({ userName: "bob", password: "Password#Value123" }), /ACCOUNT_BLOCKED/);
    });

    it("never blocks authAdmin nor the account that asks", async () => {
        await assert.rejects(service.setUserBlocked("auth-admin-id", true, "bob-id"), /NOT_FOUND/);
        await assert.rejects(service.setUserBlocked("bob-id", true, "bob-id"), /CANNOT_BLOCK_YOURSELF/);
        assert.deepEqual(revoked, []);
    });
});
