import { randomBytes } from "crypto";
import { SpinalNode } from "spinal-model-graph";
import { CONNECTION_METHODS } from "../../constant";
import { getCookies } from "../../security/authCookie";
import { BROWSER_BINDING_CLAIM, browserBindingCookieName, createBrowserBinding, findBrowserBindingSecret, getTokenBrowserBinding } from "../../security/browserBinding";
import { HttpStatusCode } from "../../utilities/http-status-code";
import { OperationError } from "../../utilities/operation-error";
import { readStoredJson } from "../../utilities/storedJson";
import { UserService } from "../authUser/userService";
import { TokensService } from "../tokens/tokenService";
import { IBuildingOpeningRequest } from "./platform.model";
import { PlatformService } from "./platformServices";

const OPENING_TTL_MS = 30_000;

type Opening = { readerId: string; buildingId: string; token: string; clientUrl: string; expiresAt: number };
type PlatformSession = { token: string; expieredToken?: number };
type OpenedBuilding = { session: PlatformSession; cookieName: string; clientUrl: string; bindingSecret: string };

/**
 * Lets a user signed in to a PAM open the portal of a building without signing in again: the PAM asks
 * for an opening, then the browser follows a link that works once, for thirty seconds, and only in the
 * browser that holds the PAM session. Without that last check, anyone could make a visitor open the
 * session of someone else. The building gets a session of its own, never the token of the PAM.
 */
export class BuildingOpeningService {
	private static instance: BuildingOpeningService;
	private readonly openings = new Map<string, Opening>();

	private constructor() {}

	public static getInstance(): BuildingOpeningService {
		if (!this.instance) this.instance = new BuildingOpeningService();
		return this.instance;
	}

	public async create(readerId: string | undefined, buildingId: string, { token, clientUrl }: IBuildingOpeningRequest): Promise<string> {
		const { building } = await this._authorize(readerId, buildingId, token);
		await this._getLoginConfig(building, clientUrl);

		const now = Date.now();
		for (const [key, { expiresAt }] of this.openings) if (expiresAt <= now) this.openings.delete(key);

		const id = randomBytes(32).toString("base64url");
		this.openings.set(id, { readerId: readerId!, buildingId, token, clientUrl, expiresAt: now + OPENING_TTL_MS });
		return id;
	}

	/** Uses the link: whatever the result, it does not work a second time. */
	public async open(id: string, cookieHeader?: string): Promise<OpenedBuilding> {
		const opening = this.openings.get(id);
		this.openings.delete(id);
		if (!opening || opening.expiresAt <= Date.now()) throw new OperationError("OPENING_EXPIRED", HttpStatusCode.GONE);

		const pamCookieNames = this._findSessionCookies(opening.token, cookieHeader);
		if (pamCookieNames.length === 0) throw new OperationError("OPENING_OTHER_BROWSER", HttpStatusCode.FORBIDDEN);

		// up to thirty seconds have passed: a right or a session may have been removed
		const { building, openSession } = await this._authorize(opening.readerId, opening.buildingId, opening.token);
		const { cookieName, clientUrl } = await this._getLoginConfig(building, opening.clientUrl);
		if (pamCookieNames.includes(cookieName)) throw new OperationError("SAME_COOKIE_NAME", HttpStatusCode.CONFLICT);

		const binding = createBrowserBinding();
		return { session: await openSession(binding.hash), cookieName, clientUrl, bindingSecret: binding.secret };
	}

	private async _authorize(readerId: string | undefined, buildingId: string, token: string) {
		const building = await PlatformService.getInstance().getReadableBuildingNode(readerId, buildingId);
		const { decoded, tokenNode } = await this._readPamSession(token, readerId!);

		const openSession = tokenNode.info.authType?.get() === CONNECTION_METHODS.saml
			? await this._prepareSsoSession(decoded, tokenNode, buildingId)
			: await UserService.getInstance().preparePlatformSession(decoded.userId, buildingId);
		return { building, openSession };
	}

	/** The session must be the one of a user, on the PAM that asks. */
	private async _readPamSession(token: unknown, readerId: string): Promise<{ decoded: any; tokenNode: SpinalNode }> {
		const invalid = () => new OperationError("USER_SESSION_INVALID", HttpStatusCode.FORBIDDEN);
		if (typeof token !== "string" || !token) throw invalid();

		const tokens = TokensService.getInstance();
		let decoded: any;
		let tokenNode: SpinalNode | undefined;
		try {
			decoded = tokens.decodeToken(token);
			tokenNode = await tokens.getTokenNode(token);
			if (tokenNode) await tokens.enforceTokenLifetime(token, tokenNode, decoded);
		} catch (error) {
			throw invalid();
		}
		if (!tokenNode || tokenNode.info.actor?.get() !== "user" || decoded.isAuthAdmin || decoded.platformId !== readerId || !decoded.userId) throw invalid();
		return { decoded, tokenNode };
	}

	/** A SAML user has no account here: the building must use the same login server and have the profile of this name. */
	private async _prepareSsoSession({ iat, exp, [BROWSER_BINDING_CLAIM]: _binding, ...claims }: any, tokenNode: SpinalNode, buildingId: string) {
		const platforms = readStoredJson<any[]>(tokenNode.info.platformList, []);
		const linked = platforms.find(({ platformId }) => platformId === buildingId);
		const profileNode = linked && claims.profile?.userProfileName && (await PlatformService.getInstance().getUserProfile(buildingId, claims.profile.userProfileName, true));
		if (!profileNode) throw new OperationError("PLATFORM_PROFILE_REQUIRED", HttpStatusCode.FORBIDDEN);

		const profile = { userProfileName: profileNode.getName().get(), userProfileBosConfigId: profileNode.info.userProfileId?.get() };
		return async (browserBinding: string): Promise<PlatformSession> => {
			const session = await TokensService.getInstance().createSSOToken(
				{ ...claims, platformId: buildingId, profile, [BROWSER_BINDING_CLAIM]: browserBinding },
				[{ id: buildingId, name: linked.platformName, idPlatformOfAdmin: linked.idPlatformOfAdmin, profile } as any],
			);
			return { token: session.info.token.get(), expieredToken: session.info.expieredToken.get() };
		};
	}

	/** The bos_config itself says whether it accepts this portal, and names its session cookie. */
	private async _getLoginConfig(building: SpinalNode, clientUrl: unknown): Promise<{ cookieName: string; clientUrl: string }> {
		const config = typeof clientUrl === "string" && clientUrl ? await PlatformService.getInstance().getPlatformLoginConfig(building.info.url.get().replace(/\/+$/, ""), clientUrl) : undefined;
		if (!config) throw new OperationError("PORTAL_NOT_ACCEPTED", HttpStatusCode.BAD_REQUEST);
		return config;
	}

	/** The names of the cookies holding this session, whatever its platform calls them; its binding must come with it. */
	private _findSessionCookies(token: string, cookieHeader?: string): string[] {
		const cookies = getCookies(cookieHeader);
		const binding = getTokenBrowserBinding(token);
		const secretsOf = (name: string) => cookies.filter((cookie) => cookie.name === browserBindingCookieName(name)).map(({ value }) => value);
		return cookies.filter(({ name, value }) => value === token && (!binding || findBrowserBindingSecret(binding, secretsOf(name)))).map(({ name }) => name);
	}
}
