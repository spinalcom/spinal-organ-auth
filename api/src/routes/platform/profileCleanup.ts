import type { SpinalNode } from "spinal-env-viewer-graph-service";
import {
	APP_PROFILE_TYPE,
	AUTH_SERVICE_APP_PROFILE_RELATION_NAME,
	AUTH_SERVICE_RELATION_TYPE_PTR_LST,
	AUTH_SERVICE_USER_PROFILE_RELATION_NAME,
	USER_PROFILE_TYPE,
} from "../../constant";
import { removeNodeFromRelationParents } from "../../utilities/graphRelations";

interface CodeProfileReference {
	platformId?: unknown;
	userProfile?: { userProfileAdminId?: unknown; userProfileBosConfigId?: unknown };
	appProfile?: { appProfileAdminId?: unknown; appProfileBosConfigId?: unknown };
}

export function unlinkCodeProfilesForPlatform(platformId: string, codes: SpinalNode[]): void {
	updateCodeProfiles(codes, (profile) => String(profile?.platformId) === platformId);
}

export async function deleteProfileAndUnlinkAssignments(profile: SpinalNode, codes: SpinalNode[]): Promise<void> {
	const profileType = profile.getType().get();
	const relationName = profileType === USER_PROFILE_TYPE
		? AUTH_SERVICE_USER_PROFILE_RELATION_NAME
		: profileType === APP_PROFILE_TYPE
			? AUTH_SERVICE_APP_PROFILE_RELATION_NAME
			: undefined;

	if (!relationName) throw new Error(`Unsupported profile type: ${profileType}`);

	const platformId = String(profile.info.platformId.get());
	const profileId = String(profile.getId().get());
	const profileConfigId = profileType === USER_PROFILE_TYPE
		? String(profile.info.userProfileId.get())
		: String(profile.info.appProfileId.get());
	const profileKey = profileType === USER_PROFILE_TYPE ? "userProfile" : "appProfile";
	const adminIdKey = profileType === USER_PROFILE_TYPE ? "userProfileAdminId" : "appProfileAdminId";
	const configIdKey = profileType === USER_PROFILE_TYPE ? "userProfileBosConfigId" : "appProfileBosConfigId";

	updateCodeProfiles(codes, (codeProfile) => {
		if (!codeProfile || String(codeProfile.platformId) !== platformId) return false;
		const reference = codeProfile[profileKey];
		return String(reference?.[adminIdKey]) === profileId
			|| (profileConfigId !== "" && String(reference?.[configIdKey]) === profileConfigId);
	});

	await removeNodeFromRelationParents(profile, relationName, AUTH_SERVICE_RELATION_TYPE_PTR_LST);
	await profile.removeFromGraph();
}

function updateCodeProfiles(codes: SpinalNode[], shouldRemove: (profile: CodeProfileReference) => boolean): void {
	for (const code of codes) {
		const profiles: unknown = code.info.profiles?.get();
		if (!Array.isArray(profiles)) continue;

		const remainingProfiles = profiles.filter((profile: unknown) => !isCodeProfileReference(profile) || !shouldRemove(profile));
		if (remainingProfiles.length !== profiles.length) {
			code.info.mod_attr("profiles", remainingProfiles);
		}
	}
}

function isCodeProfileReference(profile: unknown): profile is CodeProfileReference {
	return typeof profile === "object" && profile !== null;
}
