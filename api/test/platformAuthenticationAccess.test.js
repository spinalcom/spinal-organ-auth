const assert = require("assert").strict;
const { requirePlatformProfile } = require("../src/security/platformProfileAccess");
const { UserService } = require("../src/routes/authUser/userService");
const { ApplicationService } = require("../src/routes/authApplication/applicationService");
const { TokensService } = require("../src/routes/tokens/tokenService");

describe("platform authentication access", () => {
	it("keeps only the requested platform profile", () => {
		const profiles = [{ platformId: "platform-a" }, { platformId: "platform-b" }];
		assert.deepEqual(requirePlatformProfile(profiles, "platform-b"), [{ platformId: "platform-b" }]);
	});

	it("rejects a requested platform when no profile is assigned", () => {
		assert.throws(
			() => requirePlatformProfile([{ platformId: "platform-a" }], "platform-b"),
			(error) => error.message === "PLATFORM_PROFILE_REQUIRED" && error.status === 403,
		);
	});

	it("does not issue a user token for a platform without a user profile", async () => {
		const userService = UserService.getInstance();
		const tokenService = TokensService.getInstance();
		const originals = {
			getUserByCredentials: userService.getUserByCredentials,
			getUserPlatformList: userService.getUserPlatformList,
			createToken: tokenService.createToken,
		};
		let tokenCreated = false;
		userService.getUserByCredentials = async () => ({});
		userService.getUserPlatformList = async () => [];
		tokenService.createToken = async () => {
			tokenCreated = true;
		};

		try {
			await assert.rejects(
				() => userService.login({ userName: "user", password: "password" }, "platform-b"),
				(error) => error.message === "PLATFORM_PROFILE_REQUIRED" && error.status === 403,
			);
			assert.equal(tokenCreated, false);
		} finally {
			userService.getUserByCredentials = originals.getUserByCredentials;
			userService.getUserPlatformList = originals.getUserPlatformList;
			tokenService.createToken = originals.createToken;
		}
	});

	it("does not issue an application token for a platform without an application profile", async () => {
		const applicationService = ApplicationService.getInstance();
		const tokenService = TokensService.getInstance();
		const originals = {
			findApplicationByClientId: applicationService.findApplicationByClientId,
			verifyClientSecret: applicationService._verifyClientSecret,
			getApplicationPlatforms: applicationService._getApplicationPlatforms,
			createToken: tokenService.createToken,
		};
		const app = {
			info: { clientSecret: { get: () => "$2hashed-secret" } },
			getId: () => ({ get: () => "app-id" }),
			getName: () => ({ get: () => "Application" }),
		};
		let tokenCreated = false;
		applicationService.findApplicationByClientId = async () => app;
		applicationService._verifyClientSecret = async () => true;
		applicationService._getApplicationPlatforms = async () => [];
		tokenService.createToken = async () => {
			tokenCreated = true;
		};

		try {
			await assert.rejects(
				() => applicationService.login({ clientId: "client-id", clientSecret: "secret" }, "platform-b"),
				(error) => error.message === "PLATFORM_PROFILE_REQUIRED" && error.status === 403,
			);
			assert.equal(tokenCreated, false);
		} finally {
			applicationService.findApplicationByClientId = originals.findApplicationByClientId;
			applicationService._verifyClientSecret = originals.verifyClientSecret;
			applicationService._getApplicationPlatforms = originals.getApplicationPlatforms;
			tokenService.createToken = originals.createToken;
		}
	});

	it("rejects an existing user token when the requested platform profile is missing", async () => {
		const tokenService = TokensService.getInstance();
		const now = Math.floor(Date.now() / 1000);
		const scalar = (value) => ({ get: () => value });
		const originals = {
			decodeToken: tokenService.decodeToken,
			getTokenNode: tokenService.getTokenNode,
			getUserProfileByToken: tokenService.getUserProfileByToken,
		};
		tokenService.decodeToken = async () => ({ actor: "user", userId: "user-id", iat: now - 60, exp: now + 3600 });
		tokenService.getTokenNode = async () => ({ info: { actor: scalar("user"), userId: scalar("user-id"), createdToken: scalar(now - 60), expieredToken: scalar(now + 3600) } });
		tokenService.getUserProfileByToken = async () => undefined;

		try {
			await assert.rejects(
				() => tokenService.verifyToken("existing-token", "platform-b"),
				(error) => error.message === "PLATFORM_PROFILE_REQUIRED" && error.status === 403,
			);
		} finally {
			tokenService.decodeToken = originals.decodeToken;
			tokenService.getTokenNode = originals.getTokenNode;
			tokenService.getUserProfileByToken = originals.getUserProfileByToken;
		}
	});

	it("does not reuse a profile embedded for another platform", async () => {
		const tokenService = TokensService.getInstance();
		const originalGetTokenNode = tokenService.getTokenNode;
		tokenService.getTokenNode = async () => ({
			info: {
				platformList: { get: () => [] },
			},
		});

		try {
			const profile = await tokenService.getUserProfileByToken("token", "platform-b", {
				platformId: "platform-a",
				profile: { userProfileName: "Platform A profile" },
			});
			assert.equal(profile, undefined);
		} finally {
			tokenService.getTokenNode = originalGetTokenNode;
		}
	});
});
