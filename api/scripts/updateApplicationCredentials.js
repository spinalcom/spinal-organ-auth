const bcrypt = require("bcrypt");

function prepareCredentialChanges(application, applications, credentials) {
  if (credentials.clientId !== undefined && typeof credentials.clientId !== "string") {
    throw new Error("INVALID_CLIENT_ID");
  }
  if (credentials.clientSecret !== undefined && typeof credentials.clientSecret !== "string") {
    throw new Error("INVALID_CLIENT_SECRET");
  }
  const requestedClientId = credentials.clientId?.trim();
  const currentClientId = String(application.info.clientId.get());
  const clientId = requestedClientId && requestedClientId !== currentClientId ? requestedClientId : undefined;
  const clientSecret = credentials.clientSecret || undefined;

  if (clientId && clientId.length > 128) {
    throw new Error("INVALID_CLIENT_ID: maximum length is 128 characters.");
  }
  if (clientSecret && (clientSecret.trim().length < 16 || clientSecret.length > 256)) {
    throw new Error("INVALID_CLIENT_SECRET: use 16 to 256 characters.");
  }
  if (clientId && applications.some((candidate) =>
    candidate.getId().get() !== application.getId().get() &&
    String(candidate.info.clientId.get()).trim() === clientId
  )) {
    throw new Error("CLIENT_ID_ALREADY_USED");
  }

  const changedFields = [];
  if (clientId) changedFields.push("clientId");
  if (clientSecret) changedFields.push("clientSecret");
  if (changedFields.length === 0) throw new Error("No credential changes were provided.");

  return { clientId, clientSecret, changedFields };
}

async function applyCredentialChanges(application, changes) {
  if (changes.clientId) application.info.clientId.set(changes.clientId);
  if (changes.clientSecret) {
    application.info.clientSecret.set(await bcrypt.hash(changes.clientSecret, 10));
  }
}

async function askText(prompt) {
  const readline = require("node:readline/promises");
  const interface_ = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await interface_.question(prompt);
  } finally {
    interface_.close();
  }
}

function askHidden(prompt) {
  const input = process.stdin;
  if (!input.isTTY || typeof input.setRawMode !== "function") {
    return Promise.reject(new Error("Run this command from an interactive terminal to enter the secret safely."));
  }

  return new Promise((resolve, reject) => {
    let value = "";
    let finished = false;
    const finish = (error) => {
      if (finished) return;
      finished = true;
      input.off("data", onData);
      input.setRawMode(false);
      input.pause();
      process.stdout.write("\n");
      if (error) reject(error);
      else resolve(value);
    };
    const onData = (chunk) => {
      for (const character of chunk.toString()) {
        if (character === "\u0003" || character === "\u0004") {
          finish(new Error("Secret input cancelled."));
          return;
        }
        if (character === "\r" || character === "\n") {
          finish();
          return;
        }
        if (character === "\u007f" || character === "\b") {
          value = Array.from(value).slice(0, -1).join("");
        } else {
          value += character;
        }
      }
    };

    process.stdout.write(prompt);
    input.setRawMode(true);
    input.resume();
    input.on("data", onData);
  });
}

async function run() {
  const path = require("node:path");
  require("dotenv").config({ path: path.resolve(__dirname, "../.env") });

  const { ApplicationService } = require("../dist/routes/authApplication/applicationService");
  const { TokensService } = require("../dist/routes/tokens/tokenService");
  const { SpinalEventEmitter } = require("spinal-core-connectorjs");
  const applicationService = ApplicationService.getInstance();
  const applications = await applicationService.getApplicationNodes();

  if (applications.length === 0) throw new Error("No applications were found in the Spinal graph.");
  const selector = (await askText("Application graph ID or current clientId: ")).trim();
  const matches = applications.filter((application) =>
    application.getId().get() === selector ||
    String(application.info.clientId.get()) === selector
  );
  if (matches.length === 0) throw new Error("Application not found.");
  if (matches.length > 1) throw new Error("More than one application matched; use its graph ID.");

  const application = matches[0];
  const clientId = await askText("New clientId (leave blank to keep current): ");
  const clientSecret = await askHidden("New clientSecret (leave blank to keep current): ");
  const changes = prepareCredentialChanges(application, applications, { clientId, clientSecret });
  const name = application.getName().get();
  const confirmation = await askText(
    `Update credentials for "${name}" (${changes.changedFields.join(", ")})? Type yes to continue: `
  );
  if (confirmation.trim().toLowerCase() !== "yes") {
    console.log("Cancelled; no changes were made.");
    return;
  }

  const saveCompleted = SpinalEventEmitter.getInstance().waitEvt("spinalhub:send:response:end");
  await applyCredentialChanges(application, changes);
  await TokensService.getInstance().revokeApplicationTokens(application.getId().get());
  let timeout;
  try {
    await Promise.race([
      saveCompleted,
      new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error("Timed out waiting for SpinalHub to confirm the update.")), 30000);
      })
    ]);
  } finally {
    clearTimeout(timeout);
  }

  process.stdout.write(`Updated ${changes.changedFields.join(", ")} for "${name}".\n`, () => process.exit(0));
}

if (require.main === module) {
  run().catch((error) => {
    process.stderr.write(`${error.message || "Credential update failed."}\n`, () => process.exit(1));
  });
}

module.exports = { prepareCredentialChanges, applyCredentialChanges };
