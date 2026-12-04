import { HttpStatusCode } from "../utilities/http-status-code";
import { OperationError } from "../utilities/operation-error";

type PlatformProfile = {
	platformId?: string;
};

export function requirePlatformProfile<T extends PlatformProfile>(platformList: T[], platformId?: string): T[] {
	const profiles = Array.isArray(platformList) ? platformList : [];
	if (!platformId) return profiles;

	const matchingProfiles = profiles.filter((profile) => profile?.platformId === platformId);
	if (matchingProfiles.length === 0) {
		throw new OperationError("PLATFORM_PROFILE_REQUIRED", HttpStatusCode.FORBIDDEN);
	}

	return matchingProfiles;
}

export function assertPlatformProfile(platformId: string | undefined, profile: unknown): void {
	if (platformId && !profile) {
		throw new OperationError("PLATFORM_PROFILE_REQUIRED", HttpStatusCode.FORBIDDEN);
	}
}
