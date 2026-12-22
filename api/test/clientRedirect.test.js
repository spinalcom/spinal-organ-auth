const assert = require("assert").strict;
const { sendResponseToClientUrl } = require("../src/utilities/formatResponseHtml");
const { PlatformService } = require("../src/routes/platform/platformServices");

describe("redirect to the client after a login", () => {
    it("gets the login config from the BOS API, sets its cookie and redirects to SpinalWall", async () => {
        const platformService = PlatformService.getInstance();
        const originalGetPlatformLoginConfig = platformService.getPlatformLoginConfig;
        const cookies = [];
        let redirectUrl;
        const response = {
            req: { session: { loginClientUrl: "https://wall.example.com" } },
            cookie: (...args) => cookies.push(args),
            redirect: (value) => { redirectUrl = value; return response; },
        };
        const platform = {
            redirectUrl: "https://api.example.com/callback",
            vueClientUrl: "https://wall.example.com",
            clientId: "project-client-id",
        };

        platformService.getPlatformLoginConfig = async () => ({
            cookieName: "token_project",
            clientUrl: "https://wall.example.com",
        });

        try {
            assert.equal(await sendResponseToClientUrl(response, platform, "https://api.example.com", {
                token: "secret-token",
                expieredToken: Math.floor(Date.now() / 1000) + 60,
            }), response);
            assert.equal(cookies.length, 1);
            assert.equal(cookies[0][0], "token_project");
            assert.equal(cookies[0][1], "secret-token");
            assert.equal(cookies[0][2].httpOnly, true);
            assert.equal(redirectUrl, "https://wall.example.com");
            assert.equal(response.req.session.loginClientUrl, undefined);
        } finally {
            platformService.getPlatformLoginConfig = originalGetPlatformLoginConfig;
        }
    });
});
