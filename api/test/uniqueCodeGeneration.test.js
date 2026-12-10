const assert = require("assert").strict;
const {
    DEFAULT_UNIQUE_CODE_LENGTH,
    DEFAULT_UNIQUE_CODE_TTL_MINUTES,
    MAX_UNIQUE_CODE_LENGTH,
    MAX_UNIQUE_CODE_TTL_MINUTES,
    MIN_UNIQUE_CODE_LENGTH,
    generateUniqueCode,
    getUniqueCodeLength,
    getUniqueCodeTtlMs,
} = require("../src/security/generatedCredentials");

describe("unique code generation", () => {
    const originalLength = process.env.UNIQUE_CODE_LENGTH;
    const originalTtl = process.env.UNIQUE_CODE_TTL_MINUTES;

    afterEach(() => {
        if (originalLength === undefined) delete process.env.UNIQUE_CODE_LENGTH;
        else process.env.UNIQUE_CODE_LENGTH = originalLength;
        if (originalTtl === undefined) delete process.env.UNIQUE_CODE_TTL_MINUTES;
        else process.env.UNIQUE_CODE_TTL_MINUTES = originalTtl;
    });

    it("uses the secure default when the setting is absent or invalid", () => {
        delete process.env.UNIQUE_CODE_LENGTH;
        assert.equal(getUniqueCodeLength(), DEFAULT_UNIQUE_CODE_LENGTH);

        for (const value of ["", "invalid", "7", "8.5", "-1"]) {
            process.env.UNIQUE_CODE_LENGTH = value;
            assert.equal(getUniqueCodeLength(), DEFAULT_UNIQUE_CODE_LENGTH);
        }
    });

    it("accepts the configured length from the secure minimum", () => {
        process.env.UNIQUE_CODE_LENGTH = String(MIN_UNIQUE_CODE_LENGTH);
        assert.equal(getUniqueCodeLength(), MIN_UNIQUE_CODE_LENGTH);
        assert.equal(generateUniqueCode().length, MIN_UNIQUE_CODE_LENGTH);
    });

    it("caps excessive lengths", () => {
        process.env.UNIQUE_CODE_LENGTH = "10000";
        assert.equal(getUniqueCodeLength(), MAX_UNIQUE_CODE_LENGTH);
        assert.equal(generateUniqueCode().length, MAX_UNIQUE_CODE_LENGTH);
    });

    it("generates distinct URL-safe cryptographic codes", () => {
        const codes = new Set(Array.from({ length: 100 }, () => generateUniqueCode()));
        assert.equal(codes.size, 100);
        for (const code of codes) {
            assert.equal(code.length, DEFAULT_UNIQUE_CODE_LENGTH);
            assert.match(code, /^[A-Za-z0-9_-]+$/);
        }
    });

    it("uses a short configurable lifetime with a server-side cap", () => {
        delete process.env.UNIQUE_CODE_TTL_MINUTES;
        assert.equal(getUniqueCodeTtlMs(), DEFAULT_UNIQUE_CODE_TTL_MINUTES * 60_000);

        process.env.UNIQUE_CODE_TTL_MINUTES = "5";
        assert.equal(getUniqueCodeTtlMs(), 5 * 60_000);

        process.env.UNIQUE_CODE_TTL_MINUTES = "1000";
        assert.equal(getUniqueCodeTtlMs(), MAX_UNIQUE_CODE_TTL_MINUTES * 60_000);

        for (const value of ["", "invalid", "0", "-1", "1.5"]) {
            process.env.UNIQUE_CODE_TTL_MINUTES = value;
            assert.equal(getUniqueCodeTtlMs(), DEFAULT_UNIQUE_CODE_TTL_MINUTES * 60_000);
        }
    });
});
