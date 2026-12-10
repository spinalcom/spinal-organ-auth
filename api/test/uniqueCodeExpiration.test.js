const assert = require("assert").strict;
const SpinalUniqueCodeService = require("../src/routes/uniqueCode/codeService").default;
const { LogsService } = require("../src/routes/logs/logService");
const { TokensService } = require("../src/routes/tokens/tokenService");

function scalar(value) {
    return {
        get: () => value,
        set: (nextValue) => {
            value = nextValue;
        },
    };
}

function createCodeNode({ code = "code-1", createdAt = Date.now(), expiresAt = createdAt + 60_000, used = false } = {}) {
    const values = {
        code: scalar(code),
        used: scalar(used),
        createdAt: scalar(createdAt),
        expiresAt: scalar(expiresAt),
        usedAt: scalar(-1),
        profiles: scalar([]),
    };
    return {
        info: {
            ...values,
            mod_attr: (key, value) => values[key].set(value),
        },
        getId: () => scalar("code-id"),
    };
}

describe("unique code expiration and consumption", () => {
    const service = SpinalUniqueCodeService.getInstance();
    const tokenService = TokensService.getInstance();
    const logsService = LogsService.getInstance();

    it("rejects an expired code before creating a token", async () => {
        const originals = {
            getCode: service.getCode,
            createToken: tokenService.createToken,
        };
        let tokenCreated = false;
        service.getCode = async () => createCodeNode({ expiresAt: Date.now() - 1 });
        tokenService.createToken = async () => {
            tokenCreated = true;
        };

        try {
            await assert.rejects(
                () => service.consumeCode("expired-code"),
                (error) => error.code === 410 && error.message === "Code expired",
            );
            assert.equal(tokenCreated, false);
        } finally {
            service.getCode = originals.getCode;
            tokenService.createToken = originals.createToken;
        }
    });

    it("marks a code as used before starting asynchronous token creation", async () => {
        const originals = {
            getCode: service.getCode,
            createToken: tokenService.createToken,
            createLog: logsService.createLog,
        };
        const codeNode = createCodeNode();
        let reservedBeforeCreation = false;
        service.getCode = async () => codeNode;
        tokenService.createToken = async () => {
            reservedBeforeCreation = codeNode.info.used.get() && codeNode.info.usedAt.get() > 0;
            return {
                getName: () => scalar("token_code-1"),
                getType: () => scalar("AuthServiceToken"),
                info: {
                    token: scalar("jwt"),
                    createdToken: scalar(1),
                    expieredToken: scalar(2),
                },
            };
        };
        logsService.createLog = async () => undefined;

        try {
            const result = await service.consumeCode("code-1");
            assert.equal(reservedBeforeCreation, true);
            assert.equal(result.token, "jwt");
        } finally {
            service.getCode = originals.getCode;
            tokenService.createToken = originals.createToken;
            logsService.createLog = originals.createLog;
        }
    });

    it("derives an expiration for legacy codes that only have createdAt", () => {
        const node = createCodeNode();
        delete node.info.expiresAt;
        const formatted = service.formatCodeNode(node);

        assert.ok(formatted.expiresAt > formatted.createdAt);
        assert.equal(service.isCodeExpired(node, formatted.expiresAt), true);
    });
});
