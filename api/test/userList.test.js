const assert = require("assert").strict;
const { UserService } = require("../src/routes/authUser/userService");

describe("user list", () => {
    it("does not return the authAdmin account", async () => {
        const service = UserService.getInstance();
        const originalGetUserNodes = service.getUserNodes;
        const originalGetUserPlatforms = service._getUserPlatforms;
        const createUserNode = (userName) => ({
            getId: () => ({ get: () => `${userName}-id` }),
            getName: () => ({ get: () => userName }),
            getType: () => ({ get: () => "user" }),
            info: { userName: { get: () => userName } },
        });

        service.getUserNodes = async () => [createUserNode("authAdmin"), createUserNode("alice")];
        service._getUserPlatforms = async () => [];
        try {
            const users = await service.getUsers();
            assert.deepEqual(users.map((user) => user.userName), ["alice"]);
        } finally {
            service.getUserNodes = originalGetUserNodes;
            service._getUserPlatforms = originalGetUserPlatforms;
        }
    });

    it("never exposes authAdmin password or lockout metadata", async () => {
        const service = UserService.getInstance();
        const originalGetUserNodes = service.getUserNodes;
        const scalar = (value) => ({ get: () => value });
        const authAdmin = {
            getId: () => scalar("auth-admin-id"),
            getName: () => scalar("authAdmin"),
            getType: () => scalar("AuthServiceUser"),
            info: {
                userName: scalar("authAdmin"),
                userType: scalar("authAdmin"),
                password: scalar("bcrypt-hash-must-not-leak"),
                failedLoginAttempts: scalar(2),
                lockedUntil: scalar(Date.now() + 60_000),
                scope: scalar(["authAdmin"]),
            },
        };
        service.getUserNodes = async () => [authAdmin];

        try {
            const result = await service.getAuthAdmin();
            assert.equal(result.id, "auth-admin-id");
            assert.equal(result.userName, "authAdmin");
            assert.equal("password" in result, false);
            assert.equal("failedLoginAttempts" in result, false);
            assert.equal("lockedUntil" in result, false);
            assert.equal("scope" in result, false);
        } finally {
            service.getUserNodes = originalGetUserNodes;
        }
    });
});
