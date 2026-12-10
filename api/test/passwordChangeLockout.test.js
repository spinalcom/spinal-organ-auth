const assert = require("assert").strict;
const bcrypt = require("bcrypt");
const { SCOPES } = require("../src/scopes");
const { UsersController } = require("../src/routes/authUser/userController");
const { UserService } = require("../src/routes/authUser/userService");

function scalar(value) {
    return {
        get: () => value,
        set: (nextValue) => {
            value = nextValue;
        },
    };
}

function createUser(passwordHash) {
    const info = {
        password: scalar(passwordHash),
        failedLoginAttempts: scalar(0),
        lockedUntil: scalar(0),
    };
    info.add_attr = (key, value) => {
        info[key] = scalar(value);
    };
    return { info };
}

describe("password change lockout", () => {
    const service = UserService.getInstance();
    let originalFindUser;
    let originalMaxAttempts;
    let originalLockDuration;
    let user;
    let authAdmin;

    beforeEach(async () => {
        originalFindUser = service._findUserByUserName;
        originalMaxAttempts = process.env.MAX_LOGIN_ATTEMPTS;
        originalLockDuration = process.env.ACCOUNT_LOCK_DURATION_MINUTES;
        process.env.MAX_LOGIN_ATTEMPTS = "2";
        process.env.ACCOUNT_LOCK_DURATION_MINUTES = "1";
        user = createUser(await bcrypt.hash("Correct#Password1", 4));
        authAdmin = createUser(await bcrypt.hash("Admin#Password1", 4));
        service._findUserByUserName = async (userName, isAuthAdmin) => isAuthAdmin ? authAdmin : user;
    });

    afterEach(() => {
        service._findUserByUserName = originalFindUser;
        if (originalMaxAttempts === undefined) delete process.env.MAX_LOGIN_ATTEMPTS;
        else process.env.MAX_LOGIN_ATTEMPTS = originalMaxAttempts;
        if (originalLockDuration === undefined) delete process.env.ACCOUNT_LOCK_DURATION_MINUTES;
        else process.env.ACCOUNT_LOCK_DURATION_MINUTES = originalLockDuration;
    });

    it("counts failed old-password comparisons and locks the user", async () => {
        for (let attempt = 0; attempt < 2; attempt += 1) {
            await assert.rejects(
                () => service.updateUserPassword("alice", { userLastPassword: "wrong", newPassword: "New#Password123" }),
                (error) => error.message === "ERROR_PASSWORD" && error.status === 403,
            );
        }

        assert.equal(user.info.failedLoginAttempts.get(), 2);
        assert.ok(user.info.lockedUntil.get() > Date.now());
        await assert.rejects(
            () => service.updateUserPassword("alice", { userLastPassword: "Correct#Password1", newPassword: "New#Password123" }),
            (error) => error.message === "ACCOUNT_LOCKED" && error.status === 423,
        );
    });

    it("rejects authAdminPassword unless the authenticated principal is authAdmin", async () => {
        await assert.rejects(
            () => service.updateUserPassword("alice", { authAdminPassword: "Admin#Password1", newPassword: "New#Password123" }),
            (error) => error.message === "UNAUTHORIZED ROLE" && error.status === 403,
        );
        assert.equal(authAdmin.info.failedLoginAttempts.get(), 0);
    });

    it("counts failed authAdmin password comparisons on the authAdmin account", async () => {
        await assert.rejects(
            () => service.updateUserPassword("alice", { authAdminPassword: "wrong", newPassword: "New#Password123" }, true),
            (error) => error.message === "ERROR_PASSWORD" && error.status === 403,
        );
        assert.equal(authAdmin.info.failedLoginAttempts.get(), 1);
        assert.equal(user.info.failedLoginAttempts.get(), 0);
    });
});

describe("password change controller authorization context", () => {
    const service = UserService.getInstance();
    let originalUpdateUserPassword;

    beforeEach(() => {
        originalUpdateUserPassword = service.updateUserPassword;
        service.updateUserPassword = async (_userName, _body, allowAuthAdminPassword) => ({ allowAuthAdminPassword });
    });

    afterEach(() => {
        service.updateUserPassword = originalUpdateUserPassword;
    });

    it("only enables the administrator credential branch for an authAdmin token", async () => {
        const adminResult = await new UsersController().updateUserPassword("alice", { newPassword: "ignored" }, { user: { scope: [SCOPES.authAdmin] } });
        const userResult = await new UsersController().updateUserPassword("alice", { newPassword: "ignored" }, { user: { scope: [SCOPES.selfPasswordUpdate] } });

        assert.equal(adminResult.allowAuthAdminPassword, true);
        assert.equal(userResult.allowAuthAdminPassword, false);
    });
});
