// Shared by the `npm run setup:env` scripts of the portal, the API BOS and Auth: the same file is
// copied in the three repositories (keep the copies identical).
//
// Reads and edits a .env without losing its comments, asks the questions (or reads them from an
// answers file), shows the changes without printing secrets, and writes with a .env.bak-<date> copy.

import { randomBytes } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import readline from "node:readline";

export const COOKIE_NAME_PATTERN = /^[A-Za-z0-9_-]+$/;
export const PLACEHOLDER = /^x+$|x{4,}|change-me|example\.com|token_myproject/i;

// ---------- arguments ----------

/** Common options: --answers, --yes, --dry-run, --check, --from <dir>, --with <dir>. */
export function parseArgs(argv, usage) {
	const args = { answers: undefined, yes: false, dryRun: false, check: false, from: undefined, with: undefined };
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (arg === "--answers") args.answers = argv[++i];
		else if (arg === "--yes") args.yes = true;
		else if (arg === "--dry-run") args.dryRun = true;
		else if (arg === "--check") args.check = true;
		else if (arg === "--from") args.from = path.resolve(argv[++i]);
		else if (arg === "--with") args.with = path.resolve(argv[++i]);
		else if (arg === "--help" || arg === "-h") {
			console.log(usage);
			process.exit(0);
		} else throw new Error(`unknown argument ${arg}\n\n${usage}`);
	}
	return args;
}

// ---------- .env files ----------

export function parseLine(line) {
	const match = /^\s*(#\s*)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
	if (!match) return undefined;
	const rest = match[3];
	let value;
	let tail;
	const quote = rest[0];
	if (quote === '"' || quote === "'") {
		const end = rest.indexOf(quote, 1);
		value = end === -1 ? rest.slice(1) : rest.slice(1, end);
		tail = end === -1 ? "" : rest.slice(end + 1);
	} else {
		const comment = rest.search(/\s#/);
		value = (comment === -1 ? rest : rest.slice(0, comment)).trim();
		tail = comment === -1 ? "" : rest.slice(comment);
	}
	return { commented: Boolean(match[1]), key: match[2], value, tail };
}

export function readEnvValues(file) {
	const values = {};
	if (!file || !existsSync(file)) return values;
	for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
		const parsed = parseLine(line);
		if (parsed && !parsed.commented) values[parsed.key] = parsed.value;
	}
	return values;
}

function formatLine(key, value, tail) {
	const assignment = `${key}="${String(value).replace(/"/g, '\\"')}"`;
	const trimmedTail = (tail || "").trim();
	return trimmedTail ? `${assignment.padEnd(38)} ${trimmedTail}` : assignment;
}

/** Applies values to the text of a .env (or of its template), keeping order and comments. */
export function applyValues(text, values, addedBy) {
	const lines = text.split(/\r?\n/);
	const done = new Set();
	const active = (key) => lines.some((line) => { const p = parseLine(line); return p && !p.commented && p.key === key; });
	for (let i = 0; i < lines.length; i++) {
		const parsed = parseLine(lines[i]);
		if (!parsed || !(parsed.key in values) || done.has(parsed.key)) continue;
		// a commented example line is used only when the key has no active line
		if (parsed.commented && active(parsed.key)) continue;
		lines[i] = formatLine(parsed.key, values[parsed.key], parsed.tail);
		done.add(parsed.key);
	}
	const missing = Object.keys(values).filter((key) => !done.has(key));
	if (missing.length) {
		while (lines.length && lines[lines.length - 1] === "") lines.pop();
		lines.push("", `# Added by ${addedBy}`);
		for (const key of missing) lines.push(formatLine(key, values[key]));
	}
	return `${lines.join("\n").replace(/\n+$/, "")}\n`;
}

/** The .env of a service, or its template when there is none yet (template placeholders are never kept). */
export function loadEnv({ name, env, template }) {
	const isNew = !existsSync(env);
	if (isNew && !existsSync(template)) throw new Error(`${name}: neither ${env} nor its template ${template}`);
	return { name, env, template, isNew, current: readEnvValues(isNew ? template : env) };
}

// ---------- values ----------

export const secret = (bytes) => randomBytes(bytes).toString("base64").replace(/=+$/, "");
export const real = (value) => (value && !PLACEHOLDER.test(value) ? value : undefined);
export const splitOrigins = (value) => String(value || "").split(",").map((item) => item.trim()).filter(Boolean);

export function parseUrl(value) {
	try {
		const url = new URL(value);
		return ["http:", "https:"].includes(url.protocol) ? url : undefined;
	} catch {
		return undefined;
	}
}

export const originOf = (value) => parseUrl(String(value || "").replace(/\/+$/, ""))?.origin;
const isIp = (host) => /^[\d.]+$/.test(host) || host.includes(":");

/** Site of a host: its last two labels (right for example.com style domains, not for co.uk ones). */
export function siteOf(host) {
	if (host === "localhost" || isIp(host)) return host;
	return host.split(".").slice(-2).join(".");
}

/** Common parent domain of two hosts, for a cookie both can read; empty when there is none. */
export function commonCookieDomain(hostA, hostB) {
	if (!hostA || !hostB || hostA === hostB || isIp(hostA) || isIp(hostB) || hostA === "localhost" || hostB === "localhost") return "";
	const a = hostA.split(".").reverse();
	const b = hostB.split(".").reverse();
	const common = [];
	for (let i = 0; i < Math.min(a.length, b.length) && a[i] === b[i]; i++) common.push(a[i]);
	return common.length >= 2 ? common.reverse().join(".") : "";
}

export function hostInCookieDomain(host, domain) {
	const bare = domain.replace(/^\./, "").toLowerCase();
	return host === bare || host.endsWith(`.${bare}`);
}

// ---------- the values the portal and the API BOS must share ----------

/** Errors when the .env of the portal and the one of the API BOS do not match. */
export function checkPortalAndBos(portal, bos) {
	const errors = [];
	const portalCookie = portal.AUTH_COOKIE_NAME || "token";
	const bosCookie = bos.AUTH_COOKIE_NAME || "token";
	if (portalCookie !== bosCookie) errors.push(`AUTH_COOKIE_NAME differs: portal ${portalCookie}, API BOS ${bosCookie} (the portal would not find the session)`);
	if ((portal.AUTH_COOKIE_DOMAIN || "") !== (bos.AUTH_COOKIE_DOMAIN || "")) {
		errors.push(`AUTH_COOKIE_DOMAIN differs: portal "${portal.AUTH_COOKIE_DOMAIN || ""}", API BOS "${bos.AUTH_COOKIE_DOMAIN || ""}"`);
	}
	const apiUrl = parseUrl(portal.SPINAL_API_URL || "");
	if (apiUrl && portal.AUTH_COOKIE_DOMAIN && !hostInCookieDomain(apiUrl.hostname, portal.AUTH_COOKIE_DOMAIN)) {
		errors.push(`AUTH_COOKIE_DOMAIN ${portal.AUTH_COOKIE_DOMAIN} does not contain the API host ${apiUrl.hostname}`);
	}
	return errors;
}

// ---------- questions ----------

export const validators = {
	required: (value) => (value ? undefined : "required"),
	url: (value) => {
		const url = parseUrl(String(value).replace(/\/+$/, ""));
		if (!url) return "an http(s) URL, e.g. https://wall-project.example.com";
		if (url.pathname !== "/" || url.search) return "the origin only, without path";
		return undefined;
	},
	port: (value) => (/^\d+$/.test(value) ? undefined : "a port number"),
	optionalPort: (value) => (!value || /^\d+$/.test(value) ? undefined : "a port number, or empty"),
	project: (value) => (COOKIE_NAME_PATTERN.test(value) ? undefined : "letters, digits, _ and - only"),
	yesNo: (value) => (/^(y|yes|o|oui|n|no|non)$/i.test(value) ? undefined : "yes or no"),
	oneOf: (...choices) => (value) => (choices.includes(value) ? undefined : choices.join(" or ")),
};
export const isYes = (value) => /^(y|yes|o|oui)$/i.test(value);

/** ask(id, question, { fallback, validate, hidden }): answers file first, then the terminal or stdin. */
export function createAsker(args) {
	const presets = args.answers ? JSON.parse(readFileSync(args.answers, "utf8")) : {};
	const rl = process.stdin.isTTY ? readline.createInterface({ input: process.stdin, output: process.stdout }) : undefined;
	let piped;
	const nextPipedLine = () => {
		if (!piped) piped = readFileSync(0, "utf8").split(/\r?\n/);
		return piped.length ? piped.shift() : undefined;
	};

	async function ask(id, question, { fallback = "", validate, hidden = false } = {}) {
		if (id in presets) {
			const preset = String(presets[id]);
			const problem = validate?.(preset);
			if (problem) throw new Error(`answers file, ${id}: ${problem}`);
			return preset;
		}
		if (args.yes && fallback !== "") return fallback;
		for (;;) {
			const shown = hidden && fallback ? "(kept)" : fallback;
			const prompt = `${question} [${id}]${shown !== "" ? ` (${shown})` : ""}: `;
			let answer;
			if (rl) {
				answer = await new Promise((resolve) => {
					if (!hidden) return rl.question(prompt, resolve);
					const write = rl._writeToOutput;
					rl._writeToOutput = (text) => { if (text.includes(prompt)) write.call(rl, text); };
					rl.question(prompt, (value) => { rl._writeToOutput = write; process.stdout.write("\n"); resolve(value); });
				});
			} else {
				process.stdout.write(prompt);
				answer = args.yes ? undefined : nextPipedLine();
				process.stdout.write("\n");
				if (answer === undefined) {
					if (fallback !== "") return fallback;
					throw new Error(`no answer for ${id}: give it in the --answers file`);
				}
			}
			const value = answer.trim() || fallback;
			const problem = validate?.(value);
			if (!problem) return value;
			console.log(`  ${problem}`);
		}
	}

	return { ask, close: () => rl?.close() };
}

// ---------- changes ----------

/**
 * Shows the changes, asks for confirmation (unless --yes), writes the .env with a backup.
 * Returns true when the file was written.
 */
export async function writeChanges(service, values, { args, ask, close, secretKeys, addedBy }) {
	const lines = [];
	for (const [key, value] of Object.entries(values)) {
		const before = service.current[key];
		if (!service.isNew && before === value) continue;
		if (secretKeys.has(key)) lines.push(`  ${key}: ${before && !service.isNew ? "(secret) -> (changed)" : "(set, not shown)"}`);
		else lines.push(`  ${key}: ${before === undefined || service.isNew ? "(new)" : `"${before}"`} -> "${value}"`);
	}
	const where = path.relative(process.cwd(), service.env) || service.env;
	console.log(`\n${service.name}: ${where}${service.isNew ? ` (new, from ${path.basename(service.template)})` : ""}`);
	if (!lines.length && !service.isNew) {
		close();
		console.log("  nothing to change");
		return false;
	}
	console.log(lines.join("\n"));
	if (args.dryRun) {
		close();
		console.log("\n--dry-run: nothing written.");
		return false;
	}
	if (!args.yes) {
		const confirm = await ask("confirm", "\nWrite this .env? (yes/no)", { fallback: "no", validate: validators.yesNo });
		if (!isYes(confirm)) {
			close();
			console.log("Nothing written.");
			return false;
		}
	}
	close();
	const base = readFileSync(service.isNew ? service.template : service.env, "utf8");
	const next = applyValues(base, values, addedBy);
	if (!service.isNew) {
		const backup = `${service.env}.bak-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}`;
		copyFileSync(service.env, backup);
		chmodSync(backup, 0o600);
		console.log(`previous version: ${path.basename(backup)}`);
	}
	writeFileSync(service.env, next, { mode: 0o600 });
	// the mode above only applies to a new file
	chmodSync(service.env, 0o600);
	console.log(`written: ${where}`);
	return true;
}

/** Prints a check result and returns the exit code. */
export function report(title, { errors = [], warnings = [] }) {
	console.log(title);
	warnings.forEach((warning) => console.log(`  warning: ${warning}`));
	errors.forEach((error) => console.log(`  ERROR: ${error}`));
	if (!errors.length) console.log("  OK");
	return errors.length ? 1 : 0;
}
