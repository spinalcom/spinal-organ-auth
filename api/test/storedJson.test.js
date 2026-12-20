const assert = require("assert").strict;
const { Model } = require("spinal-core-connectorjs");
const { readStoredJson, toStoredJson } = require("../src/utilities/storedJson");
const { removeNodesOneByOne } = require("../src/utilities/removeNodes");

describe("token lists stored as JSON", () => {
	it("stores a list of platforms as a single string, without sub-models", () => {
		const info = new Model();
		const platforms = [{ platformId: "p1", userProfile: { userProfileName: "Admin", userProfileBosConfigId: "b1" } }];
		info.add_attr({ platformList: toStoredJson(platforms), scope: toStoredJson(["a:read"]) });

		assert.equal(info.platformList.constructor.name, "Str");
		assert.deepEqual(readStoredJson(info.platformList, []), platforms);
		assert.deepEqual(readStoredJson(info.scope, []), ["a:read"]);
	});

	it("still reads the tokens written by the previous versions (a tree of models)", () => {
		const info = new Model();
		info.add_attr({ platformList: [{ platformId: "p1", userProfile: { userProfileName: "Admin" } }], scope: ["a:read"] });

		assert.deepEqual(readStoredJson(info.platformList, []), [{ platformId: "p1", userProfile: { userProfileName: "Admin" } }]);
		assert.deepEqual(readStoredJson(info.scope, []), ["a:read"]);
	});

	it("falls back when the attribute is missing, empty or not JSON", () => {
		assert.deepEqual(readStoredJson(undefined, []), []);
		assert.deepEqual(readStoredJson(null, {}), {});
		assert.deepEqual(readStoredJson(toStoredJson(undefined), ["x"]), ["x"]);
		assert.deepEqual(readStoredJson("not json", []), []);
	});
});

describe("removeNodesOneByOne", () => {
	it("removes one node at a time and skips a node that fails", async () => {
		let running = 0;
		let maxRunning = 0;
		const node = (fails) => ({
			removeFromGraph: async () => {
				running++;
				maxRunning = Math.max(maxRunning, running);
				await new Promise((resolve) => setTimeout(resolve, 5));
				running--;
				if (fails) throw new Error("cannot remove");
			},
		});

		const removed = await removeNodesOneByOne([node(false), node(true), node(false)]);
		assert.equal(removed, 2);
		assert.equal(maxRunning, 1);
	});
});
