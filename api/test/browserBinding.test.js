const assert = require("assert").strict;
const jwt = require("jsonwebtoken");
const bcrypt = require("bcrypt");
const { AUTH_COOKIE_NAME, clearAuthCookie, setAuthCookie } = require("../src/security/authCookie");
const { browserBindingCookieName, createBrowserBinding, findBrowserBindingSecret, getTokenBrowserBinding, hashBrowserBinding, isBrowserBindingHash } = require("../src/security/browserBinding");
const { getToken } = require("../src/security");
const { UserService } = require("../src/routes/authUser/userService");
const { TokensService } = require("../src/routes/tokens/tokenService");
const { LogsService } = require("../src/routes/logs/logService");

const sign = (payload) => jwt.sign(payload, "browser-binding-test-secret");
const request = (headers = {}, body = {}) => ({ headers, body, get: (name) => headers[name.toLowerCase()] });

describe("tokens bound to the browser", () => {
    const originalDomain = process.env.AUTH_COOKIE_DOMAIN;
    afterEach(() => {
        if (originalDomain === undefined) delete process.env.AUTH_COOKIE_DOMAIN;
        else process.env.AUTH_COOKIE_DOMAIN = originalDomain;
    });

    it("binds a token to the hash of a random secret", () => {
        const first = createBrowserBinding();
        const second = createBrowserBinding();
        assert.notEqual(first.secret, second.secret);
        assert.equal(first.hash, hashBrowserBinding(first.secret));
        assert.ok(isBrowserBindingHash(first.hash));
        assert.ok(!isBrowserBindingHash("not-a-hash"));
        assert.equal(findBrowserBindingSecret(first.hash, [second.secret, first.secret]), first.secret);
        assert.equal(findBrowserBindingSecret(first.hash, [second.secret]), undefined);
        assert.equal(getTokenBrowserBinding(sign({ bnd: first.hash })), first.hash);
        assert.equal(getTokenBrowserBinding(sign({ userId: "u" })), undefined);
    });

    it("accepts a session of Auth only from the browser that holds its binding secret", () => {
        const binding = createBrowserBinding();
        const adminToken = sign({ userId: "admin", isAuthAdmin: true, bnd: binding.hash });
        const bindingCookie = `${browserBindingCookieName(AUTH_COOKIE_NAME)}=${binding.secret}`;

        assert.equal(getToken(request({ authorization: `Bearer ${adminToken}` })), undefined);
        assert.equal(getToken(request({ cookie: `${AUTH_COOKIE_NAME}=${adminToken}` })), undefined);
        assert.equal(getToken(request({ cookie: `${AUTH_COOKIE_NAME}=${adminToken}; ${browserBindingCookieName(AUTH_COOKIE_NAME)}=${createBrowserBinding().secret}` })), undefined);
        assert.equal(getToken(request({ cookie: `${AUTH_COOKIE_NAME}=${adminToken}; ${bindingCookie}` })), adminToken);
        assert.equal(getToken(request({ authorization: `Bearer ${adminToken}`, cookie: bindingCookie })), adminToken);

        // a user signed in to Auth itself (no platform)
        const authUserToken = sign({ userId: "alice", platformId: "", bnd: binding.hash });
        assert.equal(getToken(request({ authorization: `Bearer ${authUserToken}` })), undefined);
    });

    it("leaves the tokens of a platform to the API BOS, which calls Auth with them", () => {
        const platformToken = sign({ userId: "alice", platformId: "platform-1", bnd: createBrowserBinding().hash });
        assert.equal(getToken(request({}, { token: platformToken })), platformToken);
        assert.equal(getToken(request({ authorization: `Bearer ${platformToken}` })), platformToken);

        const unbound = sign({ userId: "app" });
        assert.equal(getToken(request({ authorization: `Bearer ${unbound}` })), unbound);
    });

    it("sets and clears the binding cookie with the session cookie", () => {
        process.env.AUTH_COOKIE_DOMAIN = "spinalcom.test";
        const calls = [];
        const response = { cookie: (...args) => calls.push(["set", ...args]), clearCookie: (...args) => calls.push(["clear", ...args]) };
        const bindingName = browserBindingCookieName("token_demo");

        setAuthCookie(response, "the-token", undefined, "token_demo", "the-secret");
        const set = calls.filter(([kind]) => kind === "set").map(([, name, value, options]) => [name, value, options.domain, options.httpOnly]);
        assert.deepEqual(set, [["token_demo", "the-token", "spinalcom.test", true], [bindingName, "the-secret", "spinalcom.test", true]]);

        calls.length = 0;
        setAuthCookie(response, "the-token", undefined, "token_demo");
        assert.deepEqual(calls.filter(([kind]) => kind === "set").map(([, name]) => name), ["token_demo"]);

        calls.length = 0;
        clearAuthCookie(response, "token_demo");
        const cleared = calls.map(([, name, options]) => [name, options.domain]);
        assert.deepEqual(cleared.sort(), [["token_demo", "spinalcom.test"], ["token_demo", undefined], [bindingName, "spinalcom.test"], [bindingName, undefined]].sort());
    });

    describe("token issued at sign-in", () => {
        const service = UserService.getInstance();
        const originals = {};
        let issued;
        let user;

        beforeEach(async () => {
            const password = await bcrypt.hash("Known#Pass12345", 4);
            const values = { userName: "alice", userType: "Simple User", password, mustChangePassword: false };
            const info = { get: () => ({ ...values }) };
            for (const key of Object.keys(values)) info[key] = { get: () => values[key], set: (next) => (values[key] = next) };
            user = { getId: () => ({ get: () => "alice-id" }), getName: () => ({ get: () => "alice" }), info };
            Object.assign(originals, {
                getUserByCredentials: service.getUserByCredentials,
                getUserPlatformList: service.getUserPlatformList,
                generateTokenData: service._generateTokenData,
                getUserTokenResponse: service._getUserTokenResponse,
                createToken: TokensService.getInstance().createToken,
                createLog: LogsService.getInstance().createLog,
            });
            service.getUserByCredentials = async () => user;
            service.getUserPlatformList = async () => [{ platformId: "platform-1" }];
            service._generateTokenData = async () => ({ userId: "alice-id", platformId: "platform-1" });
            service._getUserTokenResponse = (token) => token;
            TokensService.getInstance().createToken = async (node, tokenData) => (issued = tokenData);
            LogsService.getInstance().createLog = async () => undefined;
        });

        afterEach(() => {
            service.getUserByCredentials = originals.getUserByCredentials;
            service.getUserPlatformList = originals.getUserPlatformList;
            service._generateTokenData = originals.generateTokenData;
            service._getUserTokenResponse = originals.getUserTokenResponse;
            TokensService.getInstance().createToken = originals.createToken;
            LogsService.getInstance().createLog = originals.createLog;
        });

        it("carries the binding of the browser, and none for a client without one", async () => {
            const binding = createBrowserBinding();
            await service.login({ userName: "alice", password: "Known#Pass12345" }, "platform-1", binding.hash);
            assert.equal(issued.bnd, binding.hash);

            await service.login({ userName: "alice", password: "Known#Pass12345", browserBinding: binding.hash }, "platform-1");
            assert.equal(issued.bnd, undefined);
        });
    });
});
