const assert = require("assert").strict;
const jwt = require("jsonwebtoken");
const { PlatformService } = require("../src/routes/platform/platformServices");
const { PlatformsController } = require("../src/routes/platform/platformController");
const { BuildingOpeningService } = require("../src/routes/platform/buildingOpeningService");
const { TokensService } = require("../src/routes/tokens/tokenService");
const { UserService } = require("../src/routes/authUser/userService");
const { LogsService } = require("../src/routes/logs/logService");
const { registerRedirectToBosRoute } = require("../src/SSO/redirect/routes");
const { createBrowserBinding, hashBrowserBinding } = require("../src/security/browserBinding");

const attribute = (value) => ({ get: () => value });
const node = (id, name, info) => ({
    getId: () => attribute(id),
    getName: () => attribute(name),
    getType: () => attribute("type"),
    info: Object.fromEntries(Object.entries(info).map(([key, value]) => [key, attribute(value)])),
});
const caller = (id) => ({ user: { actor: "platform", platformId: id } });
const PORTAL = "http://portal.test";

describe("opening of a building portal from PAM", () => {
    const platformService = PlatformService.getInstance();
    const tokensService = TokensService.getInstance();
    const userService = UserService.getInstance();
    const logsService = LogsService.getInstance();
    const stubbed = [
        [platformService, "getPlatformsNodes"], [platformService, "getPlatformLoginConfig"], [platformService, "getUserProfile"],
        [tokensService, "getTokenNode"], [tokensService, "createToken"], [tokensService, "createSSOToken"],
        [userService, "getUserNodes"], [userService, "getUserPlatformList"], [userService, "getUser"], [logsService, "createLog"],
    ].map(([service, name]) => [service, name, service[name]]);
    const originalSecret = process.env.TOKEN_SECRET;
    let platforms, user, profiles, storedTokens, created, loginConfig, logs, binding, pamToken;

    const session = (claims, info = {}) => {
        const token = jwt.sign({ userId: "ana-id", platformId: "pam", profile: { userProfileName: "PAM profile", userProfileBosConfigId: "p-pam" }, ...claims }, process.env.TOKEN_SECRET, { expiresIn: 3600 });
        const { iat, exp } = jwt.decode(token);
        storedTokens.set(token, node("t", "t", { token, actor: "user", authType: "local", userId: "ana-id", createdToken: iat, expieredToken: exp, ...info }));
        return token;
    };
    const ask = async (body = {}, from = "pam", buildingId = "tower") => {
        const controller = new PlatformsController();
        const result = await controller.createBuildingOpening(caller(from), buildingId, { token: pamToken, clientUrl: PORTAL, ...body });
        return { status: controller.getStatus(), ...result };
    };
    const browserCookies = () => `other=1; pam_session=${pamToken}; pam_session_bnd=${binding.secret}`;
    const follow = async (id, cookie = browserCookies()) => {
        let handler;
        registerRedirectToBosRoute({ get: (path, callback) => { handler = callback; } });
        const answer = { status: 200, cookies: {}, headers: {} };
        const response = {
            status: (code) => { answer.status = code; return response; },
            set: (name, value) => { answer.headers[name.toLowerCase()] = value; return response; },
            type: () => response,
            send: (body) => { answer.body = body; return response; },
            cookie: (name, value, options) => { answer.cookies[name] = { value, options }; return response; },
            clearCookie: () => response,
            redirect: (url) => { answer.status = 302; answer.location = url; return response; },
        };
        await handler({ params: { openingId: id }, headers: { cookie } }, response);
        return answer;
    };

    beforeEach(() => {
        process.env.TOKEN_SECRET = "building-opening-test-secret";
        platforms = [
            node("pam", "PAM", { url: "http://pam.test", statusPlatform: "connected", platformType: "PAM" }),
            node("tower", "Tower", { url: "http://tower.test/", statusPlatform: "connected" }),
            node("waiting", "Waiting", { url: "http://waiting.test", statusPlatform: "not connected" }),
        ];
        user = { userName: "ana", userType: "Simple User" };
        profiles = [{ platformId: "tower", platformName: "Tower", userProfile: { userProfileName: "Reader", userProfileBosConfigId: "p-tower" } }];
        storedTokens = new Map();
        created = [];
        logs = [];
        loginConfig = { cookieName: "token_tower", clientUrl: PORTAL };
        binding = createBrowserBinding();
        pamToken = session({ bnd: binding.hash });

        platformService.getPlatformsNodes = async (id) => (id ? platforms.filter((entry) => entry.getId().get() === id) : platforms);
        platformService.getPlatformLoginConfig = async (url, clientUrl) => (url === "http://tower.test" && clientUrl === PORTAL ? loginConfig : undefined);
        platformService.getUserProfile = async (platformId, name) => (platformId === "tower" && name === "Reader" ? node("x", "Reader", { userProfileId: "p-tower" }) : undefined);
        tokensService.getTokenNode = async (token) => storedTokens.get(token);
        tokensService.createToken = async (userNode, data) => {
            created.push(data);
            return node("n", "token_ana", { token: "tower-session", createdToken: 1, expieredToken: Math.floor(Date.now() / 1000) + 60 });
        };
        tokensService.createSSOToken = async (data) => tokensService.createToken(undefined, data);
        userService.getUserNodes = async () => [node("ana-id", "ana", user)];
        userService.getUserPlatformList = async (userNode, platformId) => profiles.filter((entry) => entry.platformId === platformId);
        userService.getUser = async () => ({ id: "ana-id", userName: "ana" });
        logsService.createLog = async (...args) => { logs.push(args); };
    });

    afterEach(() => {
        for (const [service, name, original] of stubbed) service[name] = original;
        if (originalSecret === undefined) delete process.env.TOKEN_SECRET;
        else process.env.TOKEN_SECRET = originalSecret;
    });

    it("opens a new session of the user on the building, bound to the browser, and goes to its portal", async () => {
        const { status, id } = await ask();
        assert.equal(status, 200);
        assert.match(id, /^[A-Za-z0-9_-]{43}$/);
        assert.equal(created.length, 0);

        const answer = await follow(id);
        assert.equal(answer.location, PORTAL);
        assert.equal(answer.headers["cache-control"], "no-store");
        assert.equal(answer.cookies.token_tower.value, "tower-session");
        assert.equal(answer.cookies.token_tower.options.httpOnly, true);
        assert.equal(created.length, 1);
        assert.equal(created[0].userId, "ana-id");
        assert.equal(created[0].platformId, "tower");
        assert.deepEqual(created[0].profile, { userProfileName: "Reader", userProfileBosConfigId: "p-tower" });
        // a new secret: the one of the PAM session is not reused
        assert.equal(created[0].bnd, hashBrowserBinding(answer.cookies.token_tower_bnd.value));
        assert.notEqual(created[0].bnd, binding.hash);
        assert.equal(logs.length, 1);
    });

    it("works once only", async () => {
        const { id } = await ask();
        await follow(id);
        const second = await follow(id);
        assert.equal(second.status, 410);
        assert.deepEqual(second.cookies, {});
        assert.equal((await follow("unknown")).status, 410);
        assert.equal(created.length, 1);
    });

    it("expires after thirty seconds", async () => {
        const { id } = await ask();
        const now = Date.now;
        Date.now = () => now() + 31_000;
        try {
            assert.equal((await follow(id)).status, 410);
        } finally {
            Date.now = now;
        }
        assert.equal(created.length, 0);
    });

    it("is refused in a browser without this PAM session", async () => {
        for (const cookie of [undefined, "", `pam_session=${session({ userId: "bob-id" })}`, `pam_session=${pamToken}`, `pam_session_bnd=${binding.secret}`, `pam_session=${pamToken}; pam_session_bnd=wrong`]) {
            const { id } = await ask();
            const answer = await follow(id, cookie === undefined ? "" : cookie);
            assert.equal(answer.status, 403, cookie);
            assert.deepEqual(answer.cookies, {});
        }
        assert.equal(created.length, 0);
    });

    it("never replaces the PAM session when both platforms use the same cookie name", async () => {
        loginConfig = { cookieName: "pam_session", clientUrl: PORTAL };
        const { id } = await ask();
        const answer = await follow(id);
        assert.equal(answer.status, 409);
        assert.deepEqual(answer.cookies, {});
        assert.equal(created.length, 0);
    });

    it("is refused to a platform that is not a PAM, and for a building that is not connected", async () => {
        assert.deepEqual(await ask({}, "tower"), { status: 403, error: "BUILDINGS_READ_NOT_ALLOWED" });
        assert.deepEqual(await ask({}, "pam", "waiting"), { status: 404, error: "BUILDING_NOT_FOUND" });
    });

    it("is refused to a user without a profile on the building", async () => {
        profiles = [];
        assert.deepEqual(await ask(), { status: 403, error: "PLATFORM_PROFILE_REQUIRED" });
    });

    it("is refused to a blocked user, or one who must change the password first", async () => {
        user.blocked = true;
        assert.deepEqual(await ask(), { status: 403, error: "USER_SESSION_INVALID" });
        user.blocked = false;
        user.mustChangePassword = true;
        assert.deepEqual(await ask(), { status: 403, error: "PASSWORD_CHANGE_REQUIRED" });
    });

    it("only accepts a session of a user on the calling PAM", async () => {
        const removed = session({});
        storedTokens.delete(removed);
        const foreign = jwt.sign({ userId: "ana-id", platformId: "pam" }, "another-secret");
        for (const token of [undefined, "", 12, "nothing", removed, foreign, session({ platformId: "tower" }), session({ platformId: undefined, isAuthAdmin: true }), session({}, { actor: "application" })]) {
            assert.deepEqual(await ask({ token }), { status: 403, error: "USER_SESSION_INVALID" });
        }
    });

    it("is refused when the bos_config does not accept the portal", async () => {
        for (const clientUrl of ["http://evil.test", undefined, 3]) assert.deepEqual(await ask({ clientUrl }), { status: 400, error: "PORTAL_NOT_ACCEPTED" });
    });

    it("checks everything again when the link is followed", async () => {
        const changes = [
            () => { profiles = []; },
            () => { storedTokens.delete(pamToken); },
            () => { platforms = platforms.filter((entry) => entry.getId().get() !== "tower"); },
        ];
        for (const change of changes) {
            const before = [profiles, new Map(storedTokens), platforms];
            const { id } = await ask();
            change();
            assert.ok((await follow(id)).status >= 400);
            [profiles, storedTokens, platforms] = before;
        }
        assert.equal(created.length, 0);
    });

    it("opens the session of a SAML user, who has no account in Auth, with the profile of the same name", async () => {
        const saml = (name, platformList) => session({ userId: "eve@idp", bnd: binding.hash, userInfo: { userName: "eve@idp" }, profile: { userProfileName: name, userProfileBosConfigId: "p-pam" } }, { userId: "eve@idp", authType: "saml", platformList: JSON.stringify(platformList) });
        const linked = [{ platformId: "pam" }, { platformId: "tower", platformName: "Tower" }];

        pamToken = saml("Reader", linked);
        const answer = await follow((await ask()).id);
        assert.equal(answer.location, PORTAL);
        assert.deepEqual([created[0].userId, created[0].platformId, created[0].profile.userProfileBosConfigId], ["eve@idp", "tower", "p-tower"]);
        assert.equal(created[0].bnd, hashBrowserBinding(answer.cookies.token_tower_bnd.value));
        assert.equal("exp" in created[0] || "iat" in created[0], false);

        pamToken = saml("Unknown profile", linked);
        assert.deepEqual(await ask(), { status: 403, error: "PLATFORM_PROFILE_REQUIRED" });
        pamToken = saml("Reader", [{ platformId: "pam" }]);
        assert.deepEqual(await ask(), { status: 403, error: "PLATFORM_PROFILE_REQUIRED" });
    });
});
