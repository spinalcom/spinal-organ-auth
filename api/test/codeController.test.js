const assert = require("assert").strict;
const { UniqueCodeController } = require("../src/routes/uniqueCode/codeController");
const SpinalUniqueCodeService = require("../src/routes/uniqueCode/codeService").default;

describe("unique code listing", () => {
	it("returns available and used codes", async () => {
		const service = SpinalUniqueCodeService.getInstance();
		const originalGetAllCodes = service.getAllCodes;
		const originalFormatCodeNode = service.formatCodeNode;
		const codes = [{ code: "available", used: false }, { code: "used", used: true }];
		service.getAllCodes = async () => codes;
		service.formatCodeNode = (code) => code;

		try {
			const result = await new UniqueCodeController().getAllCode();
			assert.deepEqual(result, codes);
		} finally {
			service.getAllCodes = originalGetAllCodes;
			service.formatCodeNode = originalFormatCodeNode;
		}
	});
});
