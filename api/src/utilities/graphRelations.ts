import type { SpinalNode } from "spinal-env-viewer-graph-service";

export async function removeNodeFromRelationParents(node: SpinalNode, relationName: string, relationType: string): Promise<void> {
	const parents = await node.getParents(relationName);
	const uniqueParents = new Map<string, SpinalNode>();

	for (const parent of parents) {
		uniqueParents.set(String(parent.getId().get()), parent);
	}

	for (const parent of uniqueParents.values()) {
		await parent.removeChild(node, relationName, relationType);
	}
}
