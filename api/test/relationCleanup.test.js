const assert = require("assert").strict;
const { deleteProfileAndUnlinkAssignments, unlinkCodeProfilesForPlatform } = require("../src/routes/platform/profileCleanup");
const { loginService } = require("../src/routes/loginServer/loginServerService");
const {
	APP_PROFILE_TYPE,
	AUTH_SERVICE_APP_PROFILE_RELATION_NAME,
	AUTH_SERVICE_RELATION_TYPE_PTR_LST,
	AUTH_SERVICE_USER_PROFILE_RELATION_NAME,
	PLATFORM_TO_LOGIN_SERVER,
	USER_PROFILE_TYPE,
	LOGIN_SERVER_RELATION_NAME,
} = require("../src/constant");

function attribute(value) {
	return { get: () => value };
}

function makeCode(profiles) {
	return {
		info: {
			profiles: attribute(profiles),
			mod_attr(name, value) {
				this[name] = attribute(value);
			},
		},
	};
}

describe("graph relation cleanup", () => {
	it("removes a deleted user profile from its users and unique codes only", async () => {
		const removedLinks = [];
		let removedFromGraph = false;
		const user = {
			getId: () => attribute("user-1"),
			removeChild: async (node, relation, type) => removedLinks.push([node, relation, type]),
		};
		const profile = {
			info: { platformId: attribute("platform-1"), userProfileId: attribute("profile-config-1") },
			getId: () => attribute("profile-1"),
			getType: () => attribute(USER_PROFILE_TYPE),
			getParents: async (relation) => {
				assert.equal(relation, AUTH_SERVICE_USER_PROFILE_RELATION_NAME);
				return [user];
			},
			removeFromGraph: async () => { removedFromGraph = true; },
		};
		const matchingReference = { platformId: "platform-1", userProfile: { userProfileAdminId: "profile-1" } };
		const sameConfigOnAnotherPlatform = { platformId: "platform-2", userProfile: { userProfileBosConfigId: "profile-config-1" } };
		const unrelatedProfile = { platformId: "platform-1", appProfile: { appProfileAdminId: "app-profile-1" } };
		const code = makeCode([matchingReference, sameConfigOnAnotherPlatform, unrelatedProfile]);

		await deleteProfileAndUnlinkAssignments(profile, [code]);

		assert.equal(removedLinks.length, 1);
		assert.deepEqual(removedLinks[0], [profile, AUTH_SERVICE_USER_PROFILE_RELATION_NAME, AUTH_SERVICE_RELATION_TYPE_PTR_LST]);
		assert.deepEqual(code.info.profiles.get(), [sameConfigOnAnotherPlatform, unrelatedProfile]);
		assert.equal(removedFromGraph, true);
	});

	it("removes an application profile assignment by its external profile ID", async () => {
		const app = {
			getId: () => attribute("app-1"),
			removeChild: async (node, relation) => assert.equal(relation, AUTH_SERVICE_APP_PROFILE_RELATION_NAME),
		};
		const profile = {
			info: { platformId: attribute("platform-1"), appProfileId: attribute("app-config-1") },
			getId: () => attribute("app-profile-1"),
			getType: () => attribute(APP_PROFILE_TYPE),
			getParents: async () => [app],
			removeFromGraph: async () => {},
		};
		const code = makeCode([
			{ platformId: "platform-1", appProfile: { appProfileBosConfigId: "app-config-1" } },
			{ platformId: "platform-1", appProfile: { appProfileAdminId: "another-profile" } },
		]);

		await deleteProfileAndUnlinkAssignments(profile, [code]);

		assert.deepEqual(code.info.profiles.get(), [{ platformId: "platform-1", appProfile: { appProfileAdminId: "another-profile" } }]);
	});

	it("removes every code assignment belonging to a deleted platform", () => {
		const kept = { platformId: "platform-2" };
		const code = makeCode([{ platformId: "platform-1" }, kept]);

		unlinkCodeProfilesForPlatform("platform-1", [code]);

		assert.deepEqual(code.info.profiles.get(), [kept]);
	});

	it("detaches a deleted server from its platforms and login-server context", async () => {
		const originalGetLoginServer = loginService.getLoginServer;
		const originalLocalServer = loginService._localServer;
		const detached = [];
		let removedFromGraph = false;
		const parent = (id) => ({
			getId: () => attribute(id),
			removeChild: async (node, relation, type) => detached.push([id, node, relation, type]),
		});
		const platformA = parent("platform-a");
		const platformB = parent("platform-b");
		const context = parent("login-context");
		const server = {
			getId: () => attribute("server-1"),
			getParents: async (relation) => relation === PLATFORM_TO_LOGIN_SERVER ? [platformA, platformB] : [context],
			removeFromGraph: async () => { removedFromGraph = true; },
		};
		loginService.getLoginServer = async () => [server];
		loginService._localServer = { getId: () => attribute("local-server") };

		try {
			await loginService.deleteLoginServer("server-1");

			assert.deepEqual(
				detached.map(([id, , relation, type]) => [id, relation, type]),
				[
					["platform-a", PLATFORM_TO_LOGIN_SERVER, AUTH_SERVICE_RELATION_TYPE_PTR_LST],
					["platform-b", PLATFORM_TO_LOGIN_SERVER, AUTH_SERVICE_RELATION_TYPE_PTR_LST],
					["login-context", LOGIN_SERVER_RELATION_NAME, AUTH_SERVICE_RELATION_TYPE_PTR_LST],
				],
			);
			assert(detached.every(([, node]) => node === server));
			assert.equal(removedFromGraph, true);
		} finally {
			loginService.getLoginServer = originalGetLoginServer;
			loginService._localServer = originalLocalServer;
		}
	});
});
