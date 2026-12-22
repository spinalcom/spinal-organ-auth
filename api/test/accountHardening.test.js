// Counter-audit of 22/12/2026: 7.7.4.3, 7.7.4.6, N11, N15, N16, N18
const assert = require("assert").strict;
const bcrypt = require("bcrypt");
const express = require("express");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { UserService } = require("../src/routes/authUser/userService");
const { TokensService } = require("../src/routes/tokens/tokenService");
const { LogsService } = require("../src/routes/logs/logService");
const { limitedFileUpload } = require("../src/security/fileUploadLimits");
const { setEnvValue } = require("../writeToenvFile");

const PASSWORD = "Current#Password1";

function userNode(attributes) {
    const values = { ...attributes };
    const info = {
        get: () => ({ ...values }),
        add_attr: (key, value) => {
            values[key] = value;
            info[key] = { get: () => values[key], set: (next) => (values[key] = next) };
        },
    };
    for (const key of Object.keys(values)) info.add_attr(key, values[key]);
    return { getId: () => ({ get: () => values.userName }), getName: () => ({ get: () => values.userName }), getType: () => ({ get: () => "AuthServiceUser" }), info, values };
}

describe("account hardening", () => {
    const service = UserService.getInstance();
    const originals = {};
    let nodes;

    beforeEach(async () => {
        const password = await bcrypt.hash(PASSWORD, 4);
        nodes = {
            authAdmin: userNode({ userName: "authAdmin", userType: "authAdmin", password }),
            boss: userNode({ userName: "boss", userType: "Super User", password }),
            alice: userNode({ userName: "alice", userType: "Simple User", password }),
            blocked: userNode({ userName: "blocked", userType: "Simple User", password, blocked: true }),
        };
        Object.assign(originals, { find: service._findUserByUserName, isBlocked: service._isBlocked, format: service._formatUser, log: LogsService.getInstance().createLog, revoke: TokensService.getInstance().revokeUserTokens, compare: bcrypt.compare });
        service._findUserByUserName = async (userName) => nodes[userName];
        service._isBlocked = (user) => user.values.blocked === true;
        service._formatUser = (user) => user;
        LogsService.getInstance().createLog = async () => undefined;
        TokensService.getInstance().revokeUserTokens = async () => undefined;
    });

    afterEach(() => {
        service._findUserByUserName = originals.find;
        service._isBlocked = originals.isBlocked;
        service._formatUser = originals.format;
        LogsService.getInstance().createLog = originals.log;
        TokensService.getInstance().revokeUserTokens = originals.revoke;
        bcrypt.compare = originals.compare;
    });

    it("compares a password for an unknown user too, at the same cost", async () => {
        const costs = [];
        bcrypt.compare = async (password, hash) => {
            costs.push(bcrypt.getRounds(hash));
            return originals.compare(password, hash);
        };
        assert.equal(await service.getUserByCredentials("nobody", "wrong", false, true, true), null);
        assert.deepEqual(costs, [10]);
    });

    it("counts the wrong passwords given to a blocked account, then hides that it is blocked", async () => {
        for (let attempt = 0; attempt < 5; attempt += 1) assert.equal(await service.getUserByCredentials("blocked", "wrong", false, true, true), null);
        assert.equal(await service.getUserByCredentials("blocked", PASSWORD, false, true, true), null);
    });

    it("still names a blocked account to the one who knows its password", async () => {
        await assert.rejects(service.getUserByCredentials("blocked", PASSWORD, false, true, true), /ACCOUNT_BLOCKED/);
    });

    it("locks an administrator after repeated wrong old passwords", async () => {
        const change = (oldPassword) => service.updateAuthAdmin({ userName: "boss", oldPassword, newPassword: "Another#Password2" });
        for (let attempt = 0; attempt < 5; attempt += 1) await assert.rejects(change("wrong"), /ERROR_PASSWORD/);
        assert.ok(nodes.boss.values.lockedUntil > Date.now());
        await assert.rejects(change(PASSWORD), /ERROR_PASSWORD/);
    });

    it("refuses the current password as the new one", async () => {
        await assert.rejects(service.updateUserPassword("alice", { userLastPassword: PASSWORD, newPassword: PASSWORD }), /PASSWORD_REUSED/);
        for (const userName of ["authAdmin", "boss"]) await assert.rejects(service.updateAuthAdmin({ userName, oldPassword: PASSWORD, newPassword: PASSWORD }), /PASSWORD_REUSED/, userName);
    });

    it("still changes a password", async () => {
        await service.updateUserPassword("alice", { userLastPassword: PASSWORD, newPassword: "Another#Password2" });
        assert.ok(await bcrypt.compare("Another#Password2", nodes.alice.values.password));
    });

    it("refuses a large uploaded file and keeps the fields of a small form", async () => {
        const app = express();
        app.use(limitedFileUpload());
        app.post("/", (req, res) => res.json(req.body));
        const server = app.listen(0, "127.0.0.1");
        await new Promise((resolve) => server.once("listening", resolve));
        const send = (content) => {
            const form = new FormData();
            form.set("name", "value");
            form.set("file", new Blob([content]), "file.bin");
            return fetch(`http://127.0.0.1:${server.address().port}/`, { method: "POST", body: form });
        };
        try {
            assert.equal((await send(Buffer.alloc(3 * 1024 * 1024))).status, 413);
            assert.deepEqual(await (await send("small")).json(), { name: "value" });
        } finally {
            await new Promise((resolve) => server.close(resolve));
        }
    });

    it("leaves the .env readable by its owner only", () => {
        const directory = fs.mkdtempSync(path.join(os.tmpdir(), "auth-env-"));
        const file = path.join(directory, ".env");
        try {
            fs.writeFileSync(file, "A=1\n", { mode: 0o664 });
            setEnvValue("A", "2", file);
            assert.equal(fs.statSync(file).mode & 0o777, 0o600);
        } finally {
            fs.rmSync(directory, { recursive: true });
        }
    });
});
