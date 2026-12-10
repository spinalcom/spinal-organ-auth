#!/usr/bin/env node
// Blocking dependency audit for CI (audit BSECURE: "contrôle régulier des dépendances").
//
// Runs `npm audit` on the production dependencies of one package and fails when an advisory of
// severity --level or above (default: high) is neither fixed nor listed in audit-allowlist.json.
// An allowlist entry names the advisory, the package, why it is accepted and until when: once
// expired, it blocks again, so known debt cannot be forgotten.
//
// "Malware in spinal-…" advisories: the spinal-* names were squatted on the npm registry
// (dependency confusion). SpinalCom installs them from github.com/spinalcom, so the advisory is
// ignored only when the lockfile resolves every copy there; a copy from the registry always blocks.
//
// Usage: node scripts/audit-gate.mjs [--dir <package dir>] [--level high|critical|moderate|low]
//          [--allowlist <file>] [--generate-lock] [--baseline <YYYY-MM-DD>]
//   --generate-lock  build a package-lock.json first, for a package that has none (nothing installed)
//   --baseline       write the current blocking advisories to the allowlist, expiring on that date

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const SEVERITIES = ["info", "low", "moderate", "high", "critical"];
const TRUSTED_SOURCE = /^git\+(ssh:\/\/git@|https:\/\/)github\.com[/:]spinalcom\//i;

function parseArgs(argv) {
	const args = { dir: ".", level: "high", allowlist: undefined, generateLock: false, baseline: undefined };
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (arg === "--dir") args.dir = argv[++i];
		else if (arg === "--level") args.level = argv[++i];
		else if (arg === "--allowlist") args.allowlist = argv[++i];
		else if (arg === "--generate-lock") args.generateLock = true;
		else if (arg === "--baseline") args.baseline = argv[++i];
		else throw new Error(`unknown argument ${arg}`);
	}
	if (!SEVERITIES.includes(args.level)) throw new Error(`invalid --level ${args.level}`);
	if (args.baseline && !/^\d{4}-\d{2}-\d{2}$/.test(args.baseline)) throw new Error("--baseline needs a date YYYY-MM-DD");
	args.dir = path.resolve(args.dir);
	args.allowlist = path.resolve(args.allowlist || path.join(args.dir, "audit-allowlist.json"));
	return args;
}

function runAudit(dir) {
	try {
		return JSON.parse(execFileSync("npm", ["audit", "--omit=dev", "--json"], { cwd: dir, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }));
	} catch (error) {
		// npm audit exits with 1 when it finds vulnerabilities: the report is still on stdout
		if (error.stdout) return JSON.parse(error.stdout);
		throw error;
	}
}

function advisoryId(advisory) {
	const match = /GHSA-[a-z0-9-]+/i.exec(advisory.url || "");
	return match ? match[0] : String(advisory.source);
}

function lockSources(dir, name) {
	const lock = JSON.parse(readFileSync(path.join(dir, "package-lock.json"), "utf8"));
	return Object.entries(lock.packages || {})
		.filter(([key]) => key === `node_modules/${name}` || key.endsWith(`/node_modules/${name}`))
		.map(([key, entry]) => ({ key, resolved: entry.resolved || "" }));
}

const args = parseArgs(process.argv.slice(2));
const label = path.basename(args.dir);

if (!existsSync(path.join(args.dir, "package-lock.json"))) {
	if (!args.generateLock) throw new Error(`${args.dir}: no package-lock.json (use --generate-lock)`);
	execFileSync("npm", ["install", "--package-lock-only", "--ignore-scripts", "--no-audit", "--no-fund"], { cwd: args.dir, stdio: "inherit" });
}

const report = runAudit(args.dir);
if (report.error) throw new Error(`npm audit failed: ${report.error.summary || JSON.stringify(report.error)}`);

const minLevel = SEVERITIES.indexOf(args.level);
const allowlist = existsSync(args.allowlist) ? JSON.parse(readFileSync(args.allowlist, "utf8")) : [];
const today = new Date().toISOString().slice(0, 10);
const blocking = [];
const tolerated = [];
const squatted = [];
const usedAllowEntries = new Set();
const seen = new Set();

for (const [name, vulnerability] of Object.entries(report.vulnerabilities || {})) {
	for (const advisory of vulnerability.via) {
		if (typeof advisory === "string") continue; // reached through another package, reported there
		if (SEVERITIES.indexOf(advisory.severity) < minLevel) continue;
		const id = advisoryId(advisory);
		const key = `${id} ${name}`;
		if (seen.has(key)) continue;
		seen.add(key);
		const finding = { id, package: name, severity: advisory.severity, title: advisory.title, direct: vulnerability.isDirect };

		if (/^Malware in /i.test(advisory.title || "")) {
			const sources = lockSources(args.dir, name);
			const fromRegistry = sources.filter((source) => !TRUSTED_SOURCE.test(source.resolved));
			if (sources.length && !fromRegistry.length) squatted.push(finding);
			else blocking.push({ ...finding, reason: `installed from ${fromRegistry.map((s) => s.resolved || "?").join(", ") || "?"}: remove it and check the machines that installed it` });
			continue;
		}

		const entry = allowlist.find((item) => item.id === id && item.package === name);
		if (entry) usedAllowEntries.add(entry);
		if (entry && entry.expires >= today) tolerated.push({ ...finding, until: entry.expires });
		else blocking.push({ ...finding, reason: entry ? `allowlist entry expired on ${entry.expires}` : "not in the allowlist" });
	}
}

if (args.baseline) {
	const kept = allowlist.filter((entry) => usedAllowEntries.has(entry));
	const added = blocking
		.filter((finding) => !/^Malware in /i.test(finding.title))
		.map((finding) => ({
			id: finding.id,
			package: finding.package,
			severity: finding.severity,
			title: finding.title,
			reason: "present when the audit gate was introduced: to fix",
			expires: args.baseline,
		}));
	const next = [...kept.map((entry) => (entry.expires < today ? { ...entry, expires: args.baseline } : entry)), ...added];
	next.sort((a, b) => a.package.localeCompare(b.package) || a.id.localeCompare(b.id));
	writeFileSync(args.allowlist, `${JSON.stringify(next, null, "\t")}\n`);
	console.log(`${label}: ${next.length} entries written to ${path.relative(process.cwd(), args.allowlist)}`);
	process.exit(0);
}

const line = (f) => `  ${f.severity.padEnd(8)} ${f.package}${f.direct ? " (direct)" : ""}: ${f.title} [${f.id}]`;
console.log(`npm audit of ${label} (production dependencies, level ${args.level} and above)`);
if (squatted.length) {
	console.log(`\nName squatted on the npm registry, installed from github.com/spinalcom (ignored):`);
	squatted.forEach((f) => console.log(`  ${f.package}`));
}
if (tolerated.length) {
	console.log(`\nTolerated by ${path.basename(args.allowlist)} (${tolerated.length}):`);
	tolerated.forEach((f) => console.log(`${line(f)} until ${f.until}`));
}
const stale = allowlist.filter((entry) => !usedAllowEntries.has(entry));
if (stale.length) {
	console.log(`\nAllowlist entries no longer needed, to remove:`);
	stale.forEach((entry) => console.log(`  ${entry.package} [${entry.id}]`));
}
if (blocking.length) {
	console.log(`\nBLOCKING (${blocking.length}):`);
	blocking.forEach((f) => console.log(`${line(f)}\n           ${f.reason}`));
	console.log(`\nUpdate the dependency, or add the advisory to ${path.basename(args.allowlist)} with a reason and an expiry date.`);
	process.exit(1);
}
console.log(`\nNo blocking vulnerability.`);
