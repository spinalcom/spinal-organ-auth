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
});
