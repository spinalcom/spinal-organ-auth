const assert = require("assert").strict;
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const dotenv = require("dotenv");
const { setEnvValue } = require("../writeToenvFile");

describe("environment file updates", () => {
    it("preserves other values and safely stores quoted passwords", () => {
        const directory = fs.mkdtempSync(path.join(os.tmpdir(), "auth-env-test-"));
        const filePath = path.join(directory, ".env");
        const password = `Strong1!#"'`;

        try {
            fs.writeFileSync(filePath, [
                "# Auth settings",
                'SAMPLE_SECRET="old-password"',
                "TOKEN_SECRET=keep-this",
                "SAMPLE_SECRET='stale-password'",
            ].join("\r\n"));

            setEnvValue("SAMPLE_SECRET", password, filePath);

            const content = fs.readFileSync(filePath, "utf8");
            const parsed = dotenv.parse(content);
            assert.equal(parsed.SAMPLE_SECRET, password);
            assert.equal(parsed.TOKEN_SECRET, "keep-this");
            assert.equal((content.match(/^SAMPLE_SECRET=/gm) || []).length, 2);
            assert.match(content, /\r\n/);
        } finally {
            fs.rmSync(directory, { recursive: true, force: true });
        }
    });

    it("leaves the environment file unchanged when a value cannot be safely represented", () => {
        const directory = fs.mkdtempSync(path.join(os.tmpdir(), "auth-env-test-"));
        const filePath = path.join(directory, ".env");
        const content = "SAMPLE_SECRET=old-password\n";
        const password = "Strong1!#'\"" + String.fromCharCode(96);

        try {
            fs.writeFileSync(filePath, content);

            assert.throws(() => setEnvValue("SAMPLE_SECRET", password, filePath), /Unable to safely store/);
            assert.equal(fs.readFileSync(filePath, "utf8"), content);
        } finally {
            fs.rmSync(directory, { recursive: true, force: true });
        }
    });
});
