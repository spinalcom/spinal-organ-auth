const assert = require("assert").strict;
const bcrypt = require("bcrypt");
const { ApplicationService } = require("../src/routes/authApplication/applicationService");
const { prepareCredentialChanges, applyCredentialChanges } = require("../scripts/updateApplicationCredentials");

describe("application credential security", () => {
    const service = ApplicationService.getInstance();

    it("rejects manual client credentials through create and update payloads", () => {
        assert.throws(
            () => service._assertApplicationPayload({ name: "My app", clientId: "chosen-id" }),
            /UNKNOWN_APPLICATION_FIELD:clientId/,
        );
        assert.throws(
            () => service._assertApplicationPayload({ name: "My app", clientSecret: "a-secure-manual-secret" }),
            /UNKNOWN_APPLICATION_FIELD:clientSecret/,
        );
        assert.throws(
            () => service._assertApplicationPayload({ clientId: "chosen-id" }, true),
            /UNKNOWN_APPLICATION_FIELD:clientId/,
        );
        assert.throws(
            () => service._assertApplicationPayload({ clientSecret: "a-secure-manual-secret" }, true),
            /UNKNOWN_APPLICATION_FIELD:clientSecret/,
        );
    });

    it("supports hashed secrets and legacy clear-text secrets", async () => {
        const hash = await bcrypt.hash("generated-secret", 4);
        assert.equal(await service._verifyClientSecret("generated-secret", hash), true);
        assert.equal(await service._verifyClientSecret("wrong-secret", hash), false);
        assert.equal(await service._verifyClientSecret("legacy-secret", "legacy-secret"), true);
    });

    it("prepares and hashes credential changes for the maintenance script", async () => {
        let clientId = "old-client-id";
        let clientSecret = "old-secret-hash";
        const app = {
            info: {
                clientId: { get: () => clientId, set: (value) => { clientId = value; } },
                clientSecret: { get: () => clientSecret, set: (value) => { clientSecret = value; } },
            },
            getId: () => ({ get: () => "app-1" }),
        };
        const apps = [app, {
            info: { clientId: { get: () => "other-client-id" } },
            getId: () => ({ get: () => "app-2" }),
        }];

        const changes = prepareCredentialChanges(app, apps, {
            clientId: "new-client-id",
            clientSecret: "manual-secret-value",
        });
        await applyCredentialChanges(app, changes);

        assert.deepEqual(changes.changedFields, ["clientId", "clientSecret"]);
        assert.equal(clientId, "new-client-id");
        assert.equal(await bcrypt.compare("manual-secret-value", clientSecret), true);
        assert.throws(() => prepareCredentialChanges(app, apps, { clientSecret: "short" }), /INVALID_CLIENT_SECRET/);
        assert.throws(
            () => prepareCredentialChanges(app, apps, { clientId: "other-client-id" }),
            /CLIENT_ID_ALREADY_USED/,
        );
    });
});
