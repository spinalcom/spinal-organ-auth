const assert = require("assert").strict;
const { PlatformService } = require("../src/routes/platform/platformServices");
const {
	AUTH_SERVICE_APP_PROFILE_RELATION_NAME,
	AUTH_SERVICE_USER_PROFILE_RELATION_NAME,
} = require("../src/constant");

describe("platform profile counts", () => {
	it("returns the number of user and application profiles for each platform", async () => {
		const service = PlatformService.getInstance();
		const originalGetPlatformsNodes = service.getPlatformsNodes;
		const platform = {
			getId: () => ({ get: () => "platform-id" }),
			getType: () => ({ get: () => "platform" }),
			getName: () => ({ get: () => "Platform" }),
			info: {},
			async getChildren(relationName) {
				if (relationName === AUTH_SERVICE_USER_PROFILE_RELATION_NAME) return [{}, {}, {}];
				if (relationName === AUTH_SERVICE_APP_PROFILE_RELATION_NAME) return [{}, {}];
				throw new Error(`Unexpected relation: ${relationName}`);
			},
		};
		service.getPlatformsNodes = async () => [platform];

		try {
			const [result] = await service.getPlateforms();
			assert.equal(result.userProfiles, 3);
			assert.equal(result.appProfiles, 2);
		} finally {
			service.getPlatformsNodes = originalGetPlatformsNodes;
		}
	});
});
