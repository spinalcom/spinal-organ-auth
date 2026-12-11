const assert = require("assert").strict;
const fs = require("fs");
const path = require("path");

const controllersRoot = path.join(__dirname, "..", "src", "routes");
const publicRoutes = new Set([
    "applicationController.ts:login",
    "userController.ts:login",
    "userController.ts:loginAuthAdmin",
    "registerController.ts:registerPlatform",
    "registerController.ts:updatePlatform",
    "codeController.ts:consumeCode",
    "platformController.ts:updatePlatformToken",
    // BOS recovers its platform token with clientId + clientSecret: it has no valid token to send.
    "platformController.ts:renewPlatformToken",
]);
const authenticatedWithoutBusinessScope = new Set();

function controllerFiles(directory) {
    return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const entryPath = path.join(directory, entry.name);
        if (entry.isDirectory()) return controllerFiles(entryPath);
        return entry.name.endsWith("Controller.ts") ? [entryPath] : [];
    });
}

describe("route authorization coverage", () => {
    it("requires an explicit authorization decision on every controller route", () => {
        const discoveredPublicRoutes = new Set();
        const discoveredScopeLessRoutes = new Set();

        for (const file of controllerFiles(controllersRoot)) {
            const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
            for (let routeLine = 0; routeLine < lines.length; routeLine += 1) {
                if (!/@(?:Get|Post|Put|Delete|Patch)\(/.test(lines[routeLine])) continue;
                // a commented-out route (// @Post(...)) is not served by tsoa
                if (/^\s*\/\//.test(lines[routeLine])) continue;

                let methodLine = routeLine + 1;
                while (methodLine < lines.length && !/public\s+async\s+\w+/.test(lines[methodLine])) methodLine += 1;
                assert.ok(methodLine < lines.length, `${file}:${routeLine + 1} has no controller method`);
                const methodName = lines[methodLine].match(/public\s+async\s+(\w+)/)[1];

                let firstDecoratorLine = routeLine;
                while (firstDecoratorLine > 0 && lines[firstDecoratorLine - 1].trim().startsWith("@")) firstDecoratorLine -= 1;
                const decorators = lines.slice(firstDecoratorLine, routeLine + 1).join("\n");

                const routeId = `${path.basename(file)}:${methodName}`;
                const security = decorators.match(/@Security\("(all|jwt)"(?:,\s*\[([^\]]*)\])?\)/);
                assert.ok(security, `${routeId} has no explicit @Security decision`);

                if (security[1] === "all") {
                    assert.ok(publicRoutes.has(routeId), `${routeId} is public but is not allow-listed`);
                    discoveredPublicRoutes.add(routeId);
                    continue;
                }

                if (!security[2]) {
                    assert.ok(authenticatedWithoutBusinessScope.has(routeId), `${routeId} accepts every authenticated token without an explicit business scope`);
                    discoveredScopeLessRoutes.add(routeId);
                } else {
                    assert.match(security[2], /SCOPES\./, `${routeId} must declare at least one named scope`);
                }
            }
        }

        assert.deepEqual(discoveredPublicRoutes, publicRoutes);
        assert.deepEqual(discoveredScopeLessRoutes, authenticatedWithoutBusinessScope);
    });
});
