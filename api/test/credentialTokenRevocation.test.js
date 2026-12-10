const assert = require("assert").strict;
const bcrypt = require("bcrypt");
const { ApplicationService } = require("../src/routes/authApplication/applicationService");
const { UserService } = require("../src/routes/authUser/userService");
const { TokensService } = require("../src/routes/tokens/tokenService");
const { LogsService } = require("../src/routes/logs/logService");

const scalar = (value) => ({ get: () => value });

describe("credential token revocation", () => {
	const applicationService = ApplicationService.getInstance();
	const userService = UserService.getInstance();
	const tokenService = TokensService.getInstance();
	const logsService = LogsService.getInstance();

	it("revokes every application token after rotating its client secret", async () => {
		const originals = {
			getApplicationNodes: applicationService.getApplicationNodes,
			revokeApplicationTokens: tokenService.revokeApplicationTokens,
			createLog: logsService.createLog,
		};
		let storedHash;
		let revokedApplicationId;
		const application = {
			getId: () => scalar("application-1"),
			info: {
				clientId: scalar("client-1"),
				clientSecret: { set: (value) => { storedHash = value; } },
			},
		};
		applicationService.getApplicationNodes = async () => [application];
		tokenService.revokeApplicationTokens = async (applicationId) => {
			revokedApplicationId = applicationId;
			return 3;
		};
		logsService.createLog = async () => undefined;

		try {
			const credentials = await applicationService.rotateClientSecret("application-1");
			assert.equal(credentials.clientId, "client-1");
			assert.equal(await bcrypt.compare(credentials.clientSecret, storedHash), true);
			assert.equal(revokedApplicationId, "application-1");
		} finally {
			applicationService.getApplicationNodes = originals.getApplicationNodes;
			tokenService.revokeApplicationTokens = originals.revokeApplicationTokens;
			logsService.createLog = originals.createLog;
		}
	});

	it("revokes every user token after changing a user password", async () => {
		const originals = {
			getUserByCredentials: userService.getUserByCredentials,
			revokeUserTokens: tokenService.revokeUserTokens,
			createLog: logsService.createLog,
		};
		let storedHash;
		let revokedUserId;
		const user = {
			getId: () => scalar("user-1"),
			getType: () => scalar("User"),
			getName: () => scalar("Alice"),
			info: {
				userName: scalar("alice"),
				password: { set: (value) => { storedHash = value; } },
				mustChangePassword: { get: () => false, set: () => undefined },
				failedLoginAttempts: { set: () => undefined },
				lockedUntil: { set: () => undefined },
			},
		};
		userService.getUserByCredentials = async () => user;
		tokenService.revokeUserTokens = async (userId) => {
			revokedUserId = userId;
			return 2;
		};
		logsService.createLog = async () => undefined;

		try {
			await userService.updateUserPassword("alice", {
				userLastPassword: "Old#Password123",
				newPassword: "New#Password456",
			});
			assert.equal(await bcrypt.compare("New#Password456", storedHash), true);
			assert.equal(revokedUserId, "user-1");
		} finally {
			userService.getUserByCredentials = originals.getUserByCredentials;
			tokenService.revokeUserTokens = originals.revokeUserTokens;
			logsService.createLog = originals.createLog;
		}
	});
});
