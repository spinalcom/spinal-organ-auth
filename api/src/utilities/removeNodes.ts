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

/**
 * Removes nodes from the graph one after the other, not all at once: the nodes
 * of a list share it, and removing them together sends many concurrent changes
 * of the same list to the hub. A node that cannot be removed is skipped.
 *
 * @returns the number of nodes removed
 */
export async function removeNodesOneByOne(nodes: { removeFromGraph(): Promise<any> }[]): Promise<number> {
	let removed = 0;
	for (const node of nodes) {
		try {
			await node.removeFromGraph();
			removed++;
		} catch (error) {
			// keep going: the next purge tries this node again
		}
	}
	return removed;
}
