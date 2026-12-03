const assert = require("assert").strict;
const { auditContextMiddleware, getAuditActor, setAuditActorFromToken } = require("../src/routes/logs/auditContext");
const { LogsService, sanitizeChangedFields } = require("../src/routes/logs/logService");
const { LogsController } = require("../src/routes/logs/logController");
const { EVENTS_NAMES, EVENTS_REQUEST_NAMES, USER_LOG_CATEGORY_NAME } = require("../src/constant");

function inAuditContext(callback) {
    return new Promise((resolve, reject) => {
        auditContextMiddleware({}, {}, () => {
            try {
                resolve(callback());
            } catch (error) {
                reject(error);
            }
        });
    });
}

function attribute(value) {
    return { get: () => value };
}

describe("graph audit logs", () => {
    it("uses verified user claims as the request actor", async () => {
        const actor = await inAuditContext(() => {
            setAuditActorFromToken({ userId: "user-1", userName: "Alice" }, {});
            return getAuditActor();
        });

        assert.deepEqual(actor, { id: "user-1", name: "Alice", type: "user" });
    });

    it("identifies applications and platforms from their verified tokens", async () => {
        const application = await inAuditContext(() => {
            setAuditActorFromToken({ applicationId: "app-1", applicationName: "Portal" }, {});
            return getAuditActor();
        });
        const platform = await inAuditContext(() => {
            setAuditActorFromToken({ platformId: "platform-1", platformName: "Building" }, {}, true);
            return getAuditActor();
        });

        assert.deepEqual(application, { id: "app-1", name: "Portal", type: "application" });
        assert.deepEqual(platform, { id: "platform-1", name: "Building", type: "platform" });
    });

    it("removes secret-bearing field names from changed-field metadata", () => {
        assert.deepEqual(
            sanitizeChangedFields(["name", "clientSecret", "access_token", "authorization", "email", "name"]),
            ["name", "email"],
        );
    });

    it("persists separate actor and target data without message contents or secrets", async () => {
        const service = LogsService.getInstance();
        const originalMethods = {
            getLogsContext: service.getLogsContext,
            getEventRequestLog: service.getEventRequestLog,
            purgeLogs: service.purgeLogs,
        };
        let createdLog;
        const subject = {
            getId: () => attribute("target-1"),
            getName: () => attribute("Bob"),
            getType: () => attribute("AuthServiceUser"),
            addChildInContext: async () => {},
        };
        service.getLogsContext = async () => ({});
        service.getEventRequestLog = async () => ({
            addChildInContext: async (node) => { createdLog = node; },
        });
        service.purgeLogs = async () => {};

        try {
            await new Promise((resolve, reject) => {
                auditContextMiddleware({}, {}, () => {
                    setAuditActorFromToken({ userId: "admin-1", userName: "authAdmin", isAuthAdmin: true }, {});
                    service.createLog(
                        subject,
                        USER_LOG_CATEGORY_NAME,
                        EVENTS_NAMES.EDIT,
                        EVENTS_REQUEST_NAMES.EDIT_VALID,
                        "password must never be written",
                        { changedFields: ["name", "clientSecret", "email"] },
                    ).then(resolve, reject);
                });
            });

            assert.equal(createdLog.info.actor.actorId.get(), "admin-1");
            assert.equal(createdLog.info.subject.subjectId.get(), "target-1");
            assert.deepEqual(createdLog.info.changes.get(), ["name", "email"]);
            assert.match(createdLog.info.message.get(), /User edit succeeded: Bob\./);
            assert.doesNotMatch(createdLog.info.message.get(), /password|secret/i);
        } finally {
            service.getLogsContext = originalMethods.getLogsContext;
            service.getEventRequestLog = originalMethods.getEventRequestLog;
            service.purgeLogs = originalMethods.purgeLogs;
        }
    });

    it("formats legacy logs without confusing their old actor field for the authenticated actor", async () => {
        const log = {
            info: {
                date: attribute(123),
                message: attribute("Legacy message"),
                actor: { actorId: attribute("user-1"), actorName: attribute("Alice") },
            },
            getId: () => attribute("log-1"),
            getType: () => attribute("AuthServiceUserLog"),
            getName: () => attribute("Log"),
            getParents: async () => [],
        };

        const formatted = await LogsService.getInstance().formatLog(log);

        assert.equal(formatted.actor.actorId, "");
        assert.deepEqual(formatted.subject, { subjectId: "user-1", subjectName: "Alice", subjectType: "" });
        assert.equal(formatted.parentsInfo.parent.name, "");
        assert.equal(formatted.message, "Legacy message");
    });

    it("deletes only the requested audit log nodes", async () => {
        const service = LogsService.getInstance();
        const originalGetAllLogsNodes = service.getAllLogsNodes;
        const detached = [];
        const logs = ["log-1", "log-2"].map((id) => ({
            getId: () => attribute(id),
            getParents: async () => [
                { getId: () => attribute("event-parent"), removeChild: async (log) => detached.push([id, log.getId().get(), "event-parent"]) },
                { getId: () => attribute("subject-parent"), removeChild: async (log) => detached.push([id, log.getId().get(), "subject-parent"]) },
            ],
        }));
        service.getAllLogsNodes = async () => logs;

        try {
            const deletedCount = await service.deleteLogs(["log-1", "stale-id", "log-1"]);

            assert.equal(deletedCount, 1);
            assert.deepEqual(detached, [
                ["log-1", "log-1", "event-parent"],
                ["log-1", "log-1", "subject-parent"],
            ]);
        } finally {
            service.getAllLogsNodes = originalGetAllLogsNodes;
        }
    });

    it("validates and deduplicates audit log IDs for bulk deletion", async () => {
        const service = LogsService.getInstance();
        const originalDeleteLogs = service.deleteLogs;
        let receivedIds;
        service.deleteLogs = async (ids) => {
            receivedIds = ids;
            return ids.length;
        };

        try {
            const result = await new LogsController().deleteLogs({ ids: ["log-1", "log-1", "log-2"] });
            assert.deepEqual(result, { deletedCount: 2 });
            assert.deepEqual(receivedIds, ["log-1", "log-2"]);

            const invalidResult = await new LogsController().deleteLogs({ ids: [" "] });
            assert.deepEqual(invalidResult, { error: "Invalid log IDs" });
        } finally {
            service.deleteLogs = originalDeleteLogs;
        }
    });

    it("waits for all graph event nodes to be attached", async () => {
        const service = LogsService.getInstance();
        const originalCreateEventTypeGraph = service.createEventTypeGraph;
        const attached = [];
        service.createEventTypeGraph = async (_parent, node) => node;

        try {
            await service.createEventLogNodes(
                { addChildInContext: async (node) => {
                    await new Promise((resolve) => setTimeout(resolve, 5));
                    attached.push(node);
                } },
                {},
                ["Create", "Edit"],
                "AuditEvent",
                "HasEventLog",
            );
            assert.equal(attached.length, 2);
        } finally {
            service.createEventTypeGraph = originalCreateEventTypeGraph;
        }
    });
});
