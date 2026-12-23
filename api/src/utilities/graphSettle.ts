/*
 * Copyright 2026 SpinalCom - www.spinalcom.com
 *
 * This file is part of SpinalCore.
 *
 * Please read all of the following terms and conditions
 * of the Free Software license Agreement ("Agreement")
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

import { graphSettled } from "spinal-model-graph";

/**
 * Waits until the hub answered the changes of links made so far (a converted hub confirms them later; on a hub that was
 * not converted there is nothing to wait for). A change the hub refused was taken back: an error, so that the request
 * that made it does not answer success.
 */
export async function confirmGraphChanges(what: string): Promise<void> {
	const refused = await graphSettled();
	if (refused.length) {
		console.warn(`[graph] ${what}: the hub refused ${refused.length} change(s) of links`);
		throw { code: 409, message: `the hub refused a change of links (${what}): it was taken back` };
	}
}
