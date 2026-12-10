const assert = require("assert").strict;
const { spinalOAuth2Server } = require("../src/SSO/oauth");
const { getTokenFromRequest } = require("../src/SSO/oauth/utils");

function request({ authorization, body = {}, query = {}, method = "GET", contentType } = {}) {
    return {
        body,
        query,
        method,
        get: (name) => name === "Authorization" ? authorization : undefined,
        is: (type) => type === contentType,
    };
}

describe("OAuth token transport", () => {
    it("does not accept access_token from the URL query", () => {
        assert.equal(getTokenFromRequest(request({ query: { access_token: "leaked-query-token" } })), null);
        assert.equal(spinalOAuth2Server.options.allowBearerTokensInQueryString, false);
    });

    it("continues to accept a Bearer authorization header", () => {
        assert.equal(getTokenFromRequest(request({ authorization: "Bearer header-token" })), "header-token");
    });

    it("accepts the standard form body only on a non-GET request", () => {
        assert.equal(
            getTokenFromRequest(request({
                method: "POST",
                body: { access_token: "body-token" },
                contentType: "application/x-www-form-urlencoded",
            })),
            "body-token",
        );
        assert.equal(
            getTokenFromRequest(request({
                method: "GET",
                body: { access_token: "body-token" },
                contentType: "application/x-www-form-urlencoded",
            })),
            null,
        );
    });
});
