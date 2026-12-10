const bcrypt = require("bcrypt");

async function askText(prompt) {
  const readline = require("node:readline/promises");
  const interface_ = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await interface_.question(prompt);
  } finally {
    interface_.close();
  }
}

async function run() {
  const path = require("node:path");
  require("dotenv").config({ path: path.resolve(__dirname, "../.env") });

  const { AUTH_ADMIN_NAME } = require("../dist/constant");
  const { prepareAuthAdminPassword, applyAuthAdminPassword } = require("../dist/security/authAdminPassword");
  const { generateInitialPassword } = require("../dist/security/generatedCredentials");
  const { UserService } = require("../dist/routes/authUser/userService");
  const { TokensService } = require("../dist/routes/tokens/tokenService");
  const { SpinalEventEmitter } = require("spinal-core-connectorjs");
  const users = await UserService.getInstance().getUserNodes(AUTH_ADMIN_NAME);
  const authAdmins = users.filter((user) => user.info.userName?.get() === AUTH_ADMIN_NAME);

  if (authAdmins.length === 0) throw new Error("The authAdmin user was not found in the Spinal graph.");
  if (authAdmins.length > 1) throw new Error("More than one authAdmin user was found.");

  const authAdmin = authAdmins[0];
  const newPassword = prepareAuthAdminPassword(authAdmin, generateInitialPassword());
  const confirmation = await askText("Generate and save a new authAdmin password? Type yes to continue: ");
  if (confirmation.trim().toLowerCase() !== "yes") {
    console.log("Cancelled; no changes were made.");
    return;
  }

  const saveCompleted = SpinalEventEmitter.getInstance().waitEvt("spinalhub:send:response:end");
  await applyAuthAdminPassword(authAdmin, newPassword);
  await TokensService.getInstance().revokeUserTokens(authAdmin.getId().get());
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

  process.stdout.write(`New authAdmin password (save it now): ${newPassword}\n`, () => process.exit(0));
}

if (require.main === module) {
  run().catch((error) => {
    process.stderr.write(`${error.message || "authAdmin password update failed."}\n`, () => process.exit(1));
  });
}
