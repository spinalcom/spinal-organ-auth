const assert = require("assert").strict;
const { spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

// npm run setup:env (scripts/setup-env.mjs), run on a copy of api/
describe("npm run setup:env", function () {
	this.timeout(20_000);
	const api = path.resolve(__dirname, "..");
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "auth-env-"));
	const copy = path.join(root, "api");
	const answers = path.join(root, "answers.json");
	const run = (...args) => spawnSync(process.execPath, [path.join(copy, "scripts/setup-env.mjs"), ...args], { cwd: root, encoding: "utf8" });
	const env = () => Object.fromEntries(fs.readFileSync(path.join(copy, ".env"), "utf8").split("\n").map((line) => /^([A-Z_]+)="(.*)"/.exec(line)).filter(Boolean).map((m) => [m[1], m[2]]));

	before(() => {
		fs.mkdirSync(path.join(copy, "scripts"), { recursive: true });
		for (const file of ["scripts/setup-env.mjs", "scripts/env-tools.mjs", ".env.example"]) fs.copyFileSync(path.join(api, file), path.join(copy, file));
		fs.writeFileSync(answers, JSON.stringify({ hubPort: "7777", hubUserId: "admin", hubPassword: "test-auth-pass" }));
	});
	after(() => fs.rmSync(root, { recursive: true, force: true }));

	it("writes api/.env from the template and generates TOKEN_SECRET", () => {
		const result = run("--answers", answers, "--yes");
		assert.equal(result.status, 0, result.stdout + result.stderr);
		assert.doesNotMatch(result.stdout, /test-auth-pass/);
		const values = env();
		assert.equal(values.SPINAL_PASSWORD, "test-auth-pass");
		assert.equal(values.SPINALHUB_PORT, "7777");
		assert.equal(values.AUTH_COOKIE_NAME, "auth_token");
		assert.ok(values.TOKEN_SECRET.length >= 60);
	});

	it("keeps TOKEN_SECRET on the next runs: a new one would invalidate every token", () => {
		const before = env().TOKEN_SECRET;
		const result = run("--answers", answers, "--yes");
		assert.match(result.stdout, /nothing to change/);
		assert.equal(env().TOKEN_SECRET, before);
	});

	it("refuses an admin cookie name that looks like a project cookie", () => {
		fs.writeFileSync(answers, JSON.stringify({ ...JSON.parse(fs.readFileSync(answers, "utf8")), adminCookieName: "token_demo" }));
		const result = run("--answers", answers, "--yes");
		assert.equal(result.status, 1);
		assert.match(result.stderr, /project cookie/);
	});
});
