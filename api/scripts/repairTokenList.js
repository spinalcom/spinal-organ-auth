/*
 * Copyright 2026 SpinalCom - www.spinalcom.com
 *
 * This file is part of SpinalCore.
 *
 * Please read all of the following terms and conditions
 * of the Software license Agreement ("Agreement")
 * carefully.
 *
 * This Agreement is a legally binding contract between
 * the Licensee (as defined below) and SpinalCom that
 * sets forth the terms and conditions that govern your
 * use of the Program. By installing and/or using the
 * Program, you agree to abide by all the terms and
 * conditions stated or referenced herein.
 *
 * If you do not agree to abide by these terms and
 * conditions, do not demonstrate your acceptance and do
 * not install or use the Program.
 * You should have received a copy of the license along
 * with this file. If not, see
 * <http://resources.spinalcom.com/licenses.pdf>.
 */

/*
 * npm run repair:token-list [-- --apply] [-- --category "User Token"]
 *
 * When the hub crashes (SIGSEGV in ModelWithAttr::write_ujs) each time Auth
 * starts, a token of a category list points to a model the hub no longer has.
 * Loading that list crashes the hub, so this script never loads it: it detaches
 * the HasToken relation of the category. Auth creates a new one with the next
 * token; the tokens of that category are lost (their users sign in again).
 *
 * Without --apply it only shows what it would detach.
 */
const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });
const { spinalCore } = require("spinal-core-connectorjs");

const CONFIG_FILE = "/__users__/admin/ADMIN_config";
const args = process.argv.slice(2);
const apply = args.includes("--apply");
const categoryIndex = args.indexOf("--category");
const categoryName = categoryIndex >= 0 ? args[categoryIndex + 1] : "User Token";

const { SPINAL_USER_ID, SPINAL_PASSWORD, SPINALHUB_IP, SPINALHUB_PORT } = process.env;
const protocol = process.env.SPINALHUB_PROTOCOL || "http";
if (!SPINAL_USER_ID || !SPINAL_PASSWORD || !SPINALHUB_IP || !SPINALHUB_PORT) {
	console.error("SPINAL_USER_ID, SPINAL_PASSWORD, SPINALHUB_IP and SPINALHUB_PORT must be set in api/.env");
	process.exit(64);
}
if (!categoryName) {
	console.error('--category needs a name, for example --category "User Token"');
	process.exit(64);
}

const fail = (message) => {
	console.error(message);
	process.exit(1);
};
const timer = setTimeout(() => fail("no answer from the hub after 60 s"), 60000);

const conn = spinalCore.connect(`${protocol}://${SPINAL_USER_ID}:${encodeURIComponent(SPINAL_PASSWORD)}@${SPINALHUB_IP}:${SPINALHUB_PORT}/`);

spinalCore.load(
	conn,
	CONFIG_FILE,
	(graph) => {
		const contexts = graph.children.Ref?.hasContext?.children;
		if (!contexts) fail(`${CONFIG_FILE} has no context`);

		let tokenList;
		for (let i = 0; i < contexts.length; i++) if (contexts[i].info.name.get() === "tokenList") tokenList = contexts[i];
		const categoriesRelation = tokenList?.children?.PtrLst?.HasCategoryToken;
		if (!categoriesRelation) fail("no tokenList context with token categories");

		categoriesRelation.children.ptr.load((categories) => {
			let target;
			for (let i = 0; i < categories.length; i++) {
				const category = categories[i];
				const name = category.info.name.get();
				const relation = category.children?.PtrLst?.HasToken;
				console.log(`${name}: ${relation ? "token list attached" : "no token list"}`);
				if (name === categoryName) target = category;
			}
			if (!target) fail(`no category named "${categoryName}"`);

			const relations = target.children.PtrLst;
			if (!relations.HasToken) {
				console.log(`"${categoryName}" has no token list: nothing to do`);
				process.exit(0);
			}
			if (!apply) {
				console.log(`would detach the token list of "${categoryName}"; run again with --apply to do it`);
				process.exit(0);
			}

			relations.rem_attr("HasToken");
			console.log(`token list of "${categoryName}" detached; sending the change to the hub...`);
			setTimeout(() => {
				clearTimeout(timer);
				console.log("done. Wait for the next dump of the hub (minute 5 of each hour) before restarting it.");
				process.exit(0);
			}, 5000);
		});
	},
	() => fail(`cannot load ${CONFIG_FILE}`),
);
