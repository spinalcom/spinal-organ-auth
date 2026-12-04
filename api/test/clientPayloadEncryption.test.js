const assert = require("assert").strict;
const { createDecipheriv, createHash } = require("crypto");
const { encryptClientPayload, sendResponseToClientUrl } = require("../src/utilities/formatResponseHtml");
const { PlatformService } = require("../src/routes/platform/platformServices");

function decodeBase64Url(value) {
    const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
    return Buffer.from(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="), "base64");
}

function decrypt(payload, clientId) {
    const [version, iv, tag, ciphertext] = payload.split(".");
    assert.equal(version, "v1");
    const key = createHash("sha256").update(clientId, "utf8").digest();
    const decipher = createDecipheriv("aes-256-gcm", key, decodeBase64Url(iv));
    decipher.setAuthTag(decodeBase64Url(tag));
    return JSON.parse(Buffer.concat([decipher.update(decodeBase64Url(ciphertext)), decipher.final()]).toString("utf8"));
}

describe("client callback payload encryption", () => {
    it("encrypts an authenticated payload with a key derived from clientId", () => {
        const encrypted = encryptClientPayload({ token: "secret-token" }, "project-client-id");
        assert.deepEqual(decrypt(encrypted, "project-client-id"), { token: "secret-token" });
        assert.throws(() => decrypt(encrypted, "another-client-id"));
        assert.doesNotMatch(encrypted, /secret-token/);
    });

    it("uses a fresh nonce for every encryption", () => {
        const first = encryptClientPayload({ token: "same-token" }, "project-client-id");
        const second = encryptClientPayload({ token: "same-token" }, "project-client-id");
        assert.notEqual(first, second);
    });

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
            assert.equal(redirectUrl, "https://wall.example.com/login");
            assert.equal(response.req.session.loginClientUrl, undefined);
        } finally {
            platformService.getPlatformLoginConfig = originalGetPlatformLoginConfig;
        }
    });

    it("rejects an empty clientId", () => {
        assert.throws(() => encryptClientPayload({ token: "secret-token" }, ""), /INVALID_CLIENT_ID/);
    });
});
