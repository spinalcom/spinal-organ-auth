const assert = require("assert").strict;
const jwt = require("jsonwebtoken");
const { PlatformService } = require("../src/routes/platform/platformServices");
const { PlatformsController } = require("../src/routes/platform/platformController");
const { validatePlatformCreationPayload, validatePlatformUpdatePayload } = require("../src/routes/platform/platformPayloadValidation");

const attribute = (value) => ({ get: () => value });
const platform = (id, info) => ({
    getId: () => attribute(id),
    getName: () => attribute(info.name),
    getType: () => attribute("AuthServicePlatform"),
    info: Object.fromEntries(Object.entries(info).map(([key, value]) => [key, attribute(value)])),
});
const caller = (id, actor = "platform") => ({ user: { actor, platformId: id } });

describe("reading of the buildings by a platform such as PAM", () => {
    const service = PlatformService.getInstance();
    const originalLookup = service.getPlatformsNodes;
    const originalSecret = process.env.TOKEN_SECRET;
    let platforms;

    beforeEach(() => {
        process.env.TOKEN_SECRET = "building-read-test-secret";
        platforms = [
            platform("pam", { name: "PAM", url: "http://pam.test", statusPlatform: "connected", platformType: "PAM" }),
            platform("other-pam", { name: "Other PAM", url: "http://pam2.test", statusPlatform: "connected", platformType: "PAM" }),
            platform("tower", { name: "Tower", url: "http://tower.test/", vueClientUrl: "http://portal.test", address: "Paris", statusPlatform: "connected", clientId: "cid", TokenBosAdmin: "stored-token", clientSecret: "hash" }),
            platform("mall", { name: "Mall", url: "http://mall.test", statusPlatform: "connected", platformType: "BOS_CONFIG" }),
            platform("waiting", { name: "Waiting", url: "http://waiting.test", statusPlatform: "not connected" }),
        ];
        service.getPlatformsNodes = async (id) => (id ? platforms.filter((entry) => entry.getId().get() === id) : platforms);
    });

    afterEach(() => {
        service.getPlatformsNodes = originalLookup;
        if (originalSecret === undefined) delete process.env.TOKEN_SECRET;
        else process.env.TOKEN_SECRET = originalSecret;
    });

    it("lists the connected BOS_CONFIG platforms, without the PAM ones or any credential", async () => {
        const controller = new PlatformsController();
        assert.deepEqual(await controller.getReadableBuildings(caller("pam")), [{ id: "tower", name: "Tower", apiUrl: "http://tower.test", portalUrl: "http://portal.test", address: "Paris" }, { id: "mall", name: "Mall", apiUrl: "http://mall.test", portalUrl: undefined, address: undefined }]);
        assert.equal(controller.getStatus(), 200);
    });

    it("refuses the list to a BOS_CONFIG platform, a user or an unknown platform", async () => {
        for (const request of [caller("tower"), caller("pam", "user"), caller("unknown"), {}]) {
            const controller = new PlatformsController();
            assert.deepEqual(await controller.getReadableBuildings(request), { error: "BUILDINGS_READ_NOT_ALLOWED" });
            assert.equal(controller.getStatus(), 403);
        }
    });

    it("signs an authorization that only reads the summary of the chosen building", async () => {
        const controller = new PlatformsController();
        const { authorization, apiUrl } = await controller.authorizeBuildingRead(caller("pam"), "tower");
        assert.equal(apiUrl, "http://tower.test");
        assert.equal(controller.getHeader("Cache-Control"), "no-store");

        const token = authorization.replace(/^AuthPlatform /, "");
        assert.equal(service.verifyBosRequestToken(token, "tower", "building-summary"), true);
        assert.equal(service.verifyBosRequestToken(token, "other-pam", "building-summary"), false);
        assert.equal(service.verifyBosRequestToken(token, "tower", "sync"), false);
        assert.equal(service.verifyBosRequestToken(token, "tower", "login-config"), false);
        const { iat, exp } = jwt.decode(token);
        assert.equal(exp - iat, 60);
    });

    it("signs nothing for a BOS_CONFIG platform", async () => {
        const controller = new PlatformsController();
        assert.deepEqual(await controller.authorizeBuildingRead(caller("tower"), "tower"), { error: "BUILDINGS_READ_NOT_ALLOWED" });
        assert.equal(controller.getStatus(), 403);
    });

    it("signs nothing for a building that is unknown, not connected or is a PAM", async () => {
        for (const id of ["unknown", "waiting", "other-pam", "pam"]) {
            const controller = new PlatformsController();
            assert.deepEqual(await controller.authorizeBuildingRead(caller("pam"), id), { error: "BUILDING_NOT_FOUND" });
            assert.equal(controller.getStatus(), 404);
        }
    });

    it("accepts the types PAM and BOS_CONFIG only", () => {
        const creation = { name: "PAM", url: "http://pam.test", grant_types: ["password"] };
        for (const platformType of ["PAM", "BOS_CONFIG"]) {
            assert.deepEqual(validatePlatformUpdatePayload({ platformType }), { platformType });
            assert.equal(validatePlatformCreationPayload({ ...creation, platformType }).platformType, platformType);
        }
        for (const platformType of ["pam", "", "OTHER", true, null]) assert.throws(() => validatePlatformUpdatePayload({ platformType }), /INVALID_PLATFORM_TYPE/);
    });

    it("is a BOS_CONFIG when no type is given, at creation as for the platforms that already exist", () => {
        assert.equal(validatePlatformCreationPayload({ name: "Tower", url: "http://tower.test", grant_types: ["password"] }).platformType, "BOS_CONFIG");
        assert.equal("platformType" in validatePlatformUpdatePayload({ name: "Tower" }), false);
        assert.equal(service._formatPlatform(platforms[0]).platformType, "PAM");
        assert.equal(service._formatPlatform(platforms[2]).platformType, "BOS_CONFIG");
    });
});
