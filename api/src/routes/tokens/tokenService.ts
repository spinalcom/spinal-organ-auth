/*
 * Copyright 2021 SpinalCom - www.spinalcom.com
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

import { readStoredJson, toStoredJson } from "../../utilities/storedJson";
import { TOKEN_TYPE, AUTH_SERVICE_TOKEN_RELATION_NAME, TOKEN_LIST, AUTH_SERVICE_RELATION_TYPE_PTR_LST, USER_TOKEN_CATEGORY_TYPE, APPLICATION_TOKEN_CATEGORY_TYPE, AUTH_SERVICE_TOKEN_CATEGORY_RELATION_NAME, APPLICATION_TYPE, CONNECTION_METHODS, CODE_TOKEN_CATEGORY_TYPE } from "../../constant";
import { SpinalContext, SpinalNode } from "spinal-env-viewer-graph-service";
import { OperationError } from "../../utilities/operation-error";
import { HttpStatusCode } from "../../utilities/http-status-code";
import SpinalMiddleware from "../../spinalMiddleware";
import jwt_decode from "jwt-decode";
import { Token, Client, User } from "@node-oauth/oauth2-server";
import { RefreshTokenService } from "./refreshTokenService";
import { IPlatform } from "../platform/platform.model";
import { ApplicationService } from "../authApplication/applicationService";
import { UserService } from "../authUser/userService";
import { ITokenActor } from "./token.model";
import { PlatformService } from "../platform/platformServices";
import { assertPlatformProfile } from "../../security/platformProfileAccess";
import { canRenewBosAdminToken, getApplicationTokenTtlSeconds, getCodeTokenTtlSeconds, getPasswordChangeTokenTtlSeconds, getUserTokenTtlSeconds, hasValidBosAdminTokenLifetime, hasValidTokenLifetime } from "../../security/tokenLifetime";
import { getApplicationScopes, getCodeScopes, getUserScopes } from "../../scopes";
const jwt = require("jsonwebtoken");

export class TokensService {
	static instance: TokensService;

	private constructor() {}

	static getInstance(): TokensService {
		if (!this.instance) this.instance = new TokensService();
		return this.instance;
	}

	public async getTokenListContext(): Promise<SpinalContext> {
		const graph = await SpinalMiddleware.getInstance().getGraph();
		return graph.getContext(TOKEN_LIST);
	}

	public async createTokenListContext(): Promise<SpinalContext> {
		const graph = await SpinalMiddleware.getInstance().getGraph();
		let context = new SpinalContext(TOKEN_LIST);
		return graph.addContext(context);
	}

	public generateTokenKey() {
		// let key = process.env.TOKEN_SECRET || generator.generate({ length: 30, numbers: true, uppercase: true, strict: true });
		let key = process.env.TOKEN_SECRET;
		if (!key) throw new OperationError("MISSING_TOKEN_SECRET", HttpStatusCode.INTERNAL_SERVER_ERROR);
		// setEnvValue("TOKEN_SECRET", key);
		return key;
	}

	public generateToken(tokenData: any, actor: ITokenActor = "application") {
		const secret = this.generateTokenKey();
		return jwt.sign(tokenData, secret, { expiresIn: this._getTokenExpirationTime(actor, tokenData) });
	}

	public async addTokenToContext(tokenNode: SpinalNode, actor: ITokenActor) {
		const context = await this.getTokenListContext();
		let tokenCategory = await this.getTokenCategory(actor);

		return tokenCategory.addChildInContext(tokenNode, AUTH_SERVICE_TOKEN_RELATION_NAME, AUTH_SERVICE_RELATION_TYPE_PTR_LST, context);
	}

	public async createToken(node: SpinalNode, tokenData: any, platformList: any[], actor: ITokenActor, scope?: string[]) {
		const token = this.generateToken(tokenData, actor);
		let decodedToken: any = jwt_decode(token);
		const resolvedScope = scope || this._getDefaultScopes(actor);

		const tokenNode = new SpinalNode(`token_${node.getName().get()}`, TOKEN_TYPE);
			tokenNode.info.add_attr({
			token: token,
			authType: CONNECTION_METHODS.local,
			createdToken: decodedToken.iat,
			expieredToken: decodedToken.exp,
			actor,
			mustChangePassword: Boolean(tokenData?.mustChangePassword),
			platformList: toStoredJson(platformList || []),
			...(actor === "application" && { applicationId: node.getId().get() }),
			...(actor === "user" && { userId: node.getId().get() }),
			...(actor === "code" && { userId: node.getId().get(), applicationId: node.getId().get() }),
			scope: toStoredJson(resolvedScope),
		});

		// The token is attached to its category only: nothing reads tokens from the
		// user or application node, and each extra link is one more write to the hub.
		return this.addTokenToContext(tokenNode, actor);
	}

	public async createSSOToken(tokenData: any, platformList: (IPlatform & { profile: any })[]) {
		const token = this.generateToken(tokenData, "user");
		let decodedToken: any = jwt_decode(token);

		const tokenNode = new SpinalNode(`token_${tokenData.userId}`, TOKEN_TYPE);

		tokenNode.info.add_attr({
			token,
			authType: CONNECTION_METHODS.saml,
			actor: "user",
			createdToken: decodedToken.iat,
			expieredToken: decodedToken.exp,
			userId: tokenData.userId,
			scope: toStoredJson(getUserScopes()),
			platformList: toStoredJson(
				platformList.map((platform) => ({
					platformId: platform.id,
					platformName: platform.name,
					idPlatformOfAdmin: platform.idPlatformOfAdmin,
					userProfile: platform.profile || tokenData.profile,
				})),
			),
		});

		return this.addTokenToContext(tokenNode, "user");
	}

	public async saveOAuthToken(token: Token, client: Client, user: User) {
		const actor = user.type === APPLICATION_TYPE ? "application" : "user";
		const scope = token.scope || this._getDefaultScopes(actor);
		const mustChangePassword = actor === "user" && Boolean((user as any).mustChangePassword);
		if (!token.accessTokenExpiresAt) {
			throw new OperationError("INVALID_TOKEN", HttpStatusCode.UNAUTHORIZED);
		}
		const createdAt = Date.now();
		const allowedLifetime = mustChangePassword ? getPasswordChangeTokenTtlSeconds() : actor === "application" ? getApplicationTokenTtlSeconds() : getUserTokenTtlSeconds();
		const maximumExpiration = new Date(createdAt + allowedLifetime * 1000);
		if (token.accessTokenExpiresAt > maximumExpiration) token.accessTokenExpiresAt = maximumExpiration;

		const tokenNode = new SpinalNode(`token_${user.name}`, TOKEN_TYPE);
		tokenNode.info.add_attr({
			token: token.accessToken,
			authType: CONNECTION_METHODS.oauth2,
			actor,
			mustChangePassword,
			createdToken: createdAt,
			expieredToken: token.accessTokenExpiresAt.getTime(),
			...(actor === "application" && { applicationId: user.id }),
			...(actor === "user" && { userId: user.id }),
			scope: toStoredJson(scope),
			platformList: toStoredJson((await this._getPlatformList(actor, client, user)) || []),
			client: toStoredJson(client),
			user: toStoredJson(user),
		});

		const context = await this.getTokenListContext();
		let tokenCategory = await this.getTokenCategory(actor);

		return tokenCategory.addChildInContext(tokenNode, AUTH_SERVICE_TOKEN_RELATION_NAME, AUTH_SERVICE_RELATION_TYPE_PTR_LST, context).then(async (result) => {
			if (!mustChangePassword && token.refreshToken && token.refreshTokenExpiresAt) {
				await RefreshTokenService.getInstance().saveRefreshToken(token, client, user);
			}

			return result;
		});
	}

	public async getTokenCategory(actor: ITokenActor): Promise<SpinalNode> {
		const context = await this.getTokenListContext();

		const categoriesToken = await context.getChildren(AUTH_SERVICE_TOKEN_CATEGORY_RELATION_NAME);
		const type = this._getTokenCategoryType(actor);
		const category = categoriesToken.find((el) => el.getType().get() === type);
		if (!category) throw new OperationError("UNKNOWN_TOKEN", HttpStatusCode.NOT_FOUND);

		return category;
	}

	public async createTokenTree(): Promise<SpinalNode[]> {
		const context = await this.getTokenListContext();
		const categoryNodes = await context.getChildren(AUTH_SERVICE_TOKEN_CATEGORY_RELATION_NAME);

		let userTokenCategory = categoryNodes?.find((el) => el.getType().get() === USER_TOKEN_CATEGORY_TYPE);
		let appTokenCategory = categoryNodes?.find((el) => el.getType().get() === APPLICATION_TOKEN_CATEGORY_TYPE);
		let codeTokenCategory = categoryNodes?.find((el) => el.getType().get() === CODE_TOKEN_CATEGORY_TYPE);

		if (!userTokenCategory) {
			let node = new SpinalNode("User Token", USER_TOKEN_CATEGORY_TYPE);
			userTokenCategory = await context.addChildInContext(node, AUTH_SERVICE_TOKEN_CATEGORY_RELATION_NAME, AUTH_SERVICE_RELATION_TYPE_PTR_LST);
		}

		if (!appTokenCategory) {
			let node = new SpinalNode("Application Token", APPLICATION_TOKEN_CATEGORY_TYPE);
			appTokenCategory = await context.addChildInContext(node, AUTH_SERVICE_TOKEN_CATEGORY_RELATION_NAME, AUTH_SERVICE_RELATION_TYPE_PTR_LST);
		}

		if (!codeTokenCategory) {
			let node = new SpinalNode("Code Token", CODE_TOKEN_CATEGORY_TYPE);
			codeTokenCategory = await context.addChildInContext(node, AUTH_SERVICE_TOKEN_CATEGORY_RELATION_NAME, AUTH_SERVICE_RELATION_TYPE_PTR_LST);
		}

		return [userTokenCategory, appTokenCategory, codeTokenCategory];
	}

	public async getTokens() {
		const tokens = await this.getAllTokensNode();
		return tokens.map(this._formatToken);
	}

	public async getUserTokens() {
		const userTokens = await this._getUserTokensNode();
		return userTokens.map(this._formatToken);
	}

	public async getApplicationTokens() {
		const appTokens = await this._getApplicationTokensNode();
		return appTokens.map(this._formatToken);
	}

	public async getCodeTokens() {
		const codeTokens = await this._getCodeTokensNode();
		return codeTokens.map(this._formatToken);
	}

	public decodeToken(token: string, ignoreExpiration: boolean = false) {
		const secret = this.generateTokenKey();
		return jwt.verify(token, secret, { ignoreExpiration });
	}

	public async checkIfItsPlatformToken(token: string, decodedToken?: any): Promise<any> {
		try {
			const plateforms = await PlatformService.getInstance().getPlatformsNodes();
			const found = plateforms.find((platform) => platform.info.TokenBosAdmin?.get() === token);
			if (!found) throw new OperationError("INVALID_TOKEN", HttpStatusCode.UNAUTHORIZED);

			const decoded = decodedToken || this.decodeToken(token);
			if (!hasValidBosAdminTokenLifetime(decoded)) {
				if (!canRenewBosAdminToken(decoded, found.getName().get())) found.info.TokenBosAdmin.set("");
				throw new OperationError("INVALID_TOKEN", HttpStatusCode.UNAUTHORIZED);
			}

			return found;
		} catch (error) {
			throw new OperationError("INVALID_TOKEN", HttpStatusCode.UNAUTHORIZED);
		}
	}

	public async verifyToken(tokenParam: string, platformId?: string, actor?: ITokenActor) {
		const decoded = await this.decodeToken(tokenParam);

		let tokenIsAlreadyInGraph = await this.getTokenNode(tokenParam);
		if (!tokenIsAlreadyInGraph) {
			tokenIsAlreadyInGraph = await this.checkIfItsPlatformToken(tokenParam);

			if (!tokenIsAlreadyInGraph) throw new OperationError("INVALID_TOKEN", HttpStatusCode.UNAUTHORIZED);
		}

		await this.enforceTokenLifetime(tokenParam, tokenIsAlreadyInGraph, decoded);

		const storedActor = tokenIsAlreadyInGraph?.info?.actor?.get?.();
		const storedUserId = tokenIsAlreadyInGraph?.info?.userId?.get?.();
		const storedApplicationId = tokenIsAlreadyInGraph?.info?.applicationId?.get?.();
		const inferredActor = storedUserId && !storedApplicationId ? "user" : storedApplicationId && !storedUserId ? "application" : undefined;
		const resolvedActor = actor || (decoded as any).actor || storedActor || inferredActor || "code";
		const { iat, exp, ...copyWithoutIatAndExp } = decoded as any;
		const profile = await this._getProfileByActor(tokenParam, resolvedActor, platformId, decoded);
		if (resolvedActor === "user" || resolvedActor === "application" || resolvedActor === "app") {
			assertPlatformProfile(platformId, profile);
		}

		const copy = Object.assign(copyWithoutIatAndExp, {
			createdToken: iat,
			expieredToken: exp,
			token: tokenParam,
			profile,
		});

		return copy;
	}

	private _getProfileByActor(token: string, actor: ITokenActor, platformId: string | undefined, decoded: any) {
		switch (actor) {
			case "user":
				return this.getUserProfileByToken(token, platformId, decoded);
			case "application":
			case "app":
				return this.getAppProfileByToken(token, platformId, decoded);
			// case "code":
			default:
				return this.getCodeProfileByToken(token, platformId, decoded);
			// return {}
		}
	}

	public async getTokenInfo(tokenParam: string) {
		const token = await this.getTokenNode(tokenParam);
		if (!token) return;

		return this._formatToken(token);
	}

	public async enforceTokenLifetime(token: string, tokenMetadata: any, decoded: any): Promise<void> {
		const metadata = this._getTokenMetadata(tokenMetadata);
		if (hasValidTokenLifetime(metadata, decoded)) return;

		await this.removeToken(token);
		throw new OperationError("TOKEN_EXPIRED", HttpStatusCode.UNAUTHORIZED);
	}

	/////////////////////////////// PROFILE //////////////////////////////////////

	public async getUserProfileByToken(Token: string, platformId?: string, decoded?: any) {
		try {
			decoded = decoded || this.decodeToken(Token);
			if (decoded?.profile && (!platformId || decoded.platformId === platformId)) return decoded.profile;

			const token = await this.getTokenNode(Token);
			const userId = token?.info?.userId?.get();

			if (!token || !token.info?.platformList) return;

			const platforms = readStoredJson<any[]>(token.info.platformList, []);
			let platform = platforms.find((el: any) => el.platformId === platformId);
			if (!platform) {
				if (!userId) return;

				const userPlatforms = await UserService.getInstance().getUserPlatformList(userId, platformId);
				platform = (userPlatforms || []).find((el: any) => el.platformId === platformId);
				if (!platform) return;
			}

			return {
				token: Token,
				platformId: platformId,
				userProfileName: platform.userProfile.userProfileName,
				userProfileBosConfigId: platform.userProfile.userProfileBosConfigId,
			};
		} catch (error) {
			return;
		}
	}

	public async getAppProfileByToken(token: string, platformId?: string, decoded?: any) {
		try {
			decoded = decoded || this.decodeToken(token);
			if (decoded?.profile && (!platformId || decoded.platformId === platformId)) return decoded.profile;

			const tokenNode = await this.getTokenNode(token);
			if (!tokenNode || !tokenNode.info?.platformList) return;

			const platforms = readStoredJson<any[]>(tokenNode.info.platformList, []);

			const platform = platforms.find((el: any) => el.platformId === platformId);
			if (!platform) return;
			return {
				token,
				platformId: platformId,
				appProfileName: platform.appProfile.appProfileName,
				appProfileBosConfigId: platform.appProfile.appProfileBosConfigId,
			};
		} catch (error) {
			return;
		}
	}

	public async getCodeProfileByToken(token: string, platformId?: string, decoded?: any) {
		try {
			decoded = decoded || this.decodeToken(token);
			if (decoded && decoded.profile) return decoded.profile;

			const tokenNode = await this.getTokenNode(token);
			if (!tokenNode || !tokenNode.info?.platformList) return;

			const platforms = readStoredJson<any[]>(tokenNode.info.platformList, []);
			const platform = platforms.find((el: any) => el.platformId === platformId);
			if (!platform) return;

			let res = {};

			if (platform.appProfile) {
				res = {
					appProfileName: platform.appProfile.appProfileName,
					appProfileBosConfigId: platform.appProfile.appProfileBosConfigId,
				};
			} else if (platform.userProfile) {
				res = {
					userProfileName: platform.userProfile.userProfileName,
					userProfileBosConfigId: platform.userProfile.userProfileBosConfigId,
				};
			}

			return { token, platformId: platformId, ...res };
		} catch (error) {
			return;
		}
	}

	public async removeToken(token: string | SpinalNode): Promise<boolean> {
		try {
			let tokenNode: SpinalNode | string | undefined = token;

			if (typeof tokenNode == "string") tokenNode = await this.getTokenNode(token as string);

			if (!tokenNode) return false;

			await tokenNode.removeFromGraph();
			return true;
		} catch (error) {
			return false;
		}
	}

	public async revokeUserTokens(userId: string): Promise<number> {
		const userTokens = await this._getUserTokensNode();
		const matchingTokens = userTokens.filter((token) => token.info?.userId?.get?.() === userId);
		const removed = await this._removeTokensOneByOne(matchingTokens);
		const removedRefreshTokens = await RefreshTokenService.getInstance().revokeUserRefreshTokens(userId);
		return removed + removedRefreshTokens;
	}

	public async revokeApplicationTokens(applicationId: string): Promise<number> {
		const applicationTokens = await this._getApplicationTokensNode();
		const matchingTokens = applicationTokens.filter((token) => token.info?.applicationId?.get?.() === applicationId);
		const removed = await this._removeTokensOneByOne(matchingTokens);
		const removedRefreshTokens = await RefreshTokenService.getInstance().revokeUserRefreshTokens(applicationId);
		return removed + removedRefreshTokens;
	}

	public async revokeTokensForUsersRequiringPasswordChange(): Promise<number> {
		const users = await UserService.getInstance().getUserNodes();
		const restrictedUserIds = new Set(
			users.filter((user) => Boolean(user.info?.mustChangePassword?.get?.())).map((user) => user.getId().get()),
		);
		if (restrictedUserIds.size === 0) return 0;

		let removed = 0;
		for (const userId of restrictedUserIds) removed += await this.revokeUserTokens(userId);
		return removed;
	}

	async getTokenNode(token: string): Promise<SpinalNode | undefined> {
		const tokens = await this.getAllTokensNode();
		return tokens.find((el) => el.info?.token?.get() === token);
	}

	/////////////////////////////// PURGE //////////////////////////////////////

	public async purgeInvalidToken(): Promise<number> {
		const tokens = await this.getAllTokensNode();
		const invalid = tokens.filter((token) => !hasValidTokenLifetime(this._getTokenMetadata(token), undefined));
		return this._removeTokensOneByOne(invalid);
	}

	/** one removal at a time: the tokens share the list of their category */
	private async _removeTokensOneByOne(tokens: SpinalNode[]): Promise<number> {
		let removed = 0;
		for (const token of tokens) if (await this.removeToken(token)) removed++;
		return removed;
	}

	public getAllTokensNode(): Promise<SpinalNode[]> {
		return Promise.all([this._getApplicationTokensNode(), this._getUserTokensNode(), this._getCodeTokensNode()]).then((result) => {
			return result.flat();
			// if (!token) return result.flat();
			// return result.flat().filter((el) => el.info?.token?.get() === token);
		});
	}

	async getTokenByCategoryType(categoryType: string): Promise<SpinalNode[]> {
		const graph = await SpinalMiddleware.getInstance().getGraph();
		const context = await graph.getContext(TOKEN_LIST);
		const categoriesToken = await context.getChildren(AUTH_SERVICE_TOKEN_CATEGORY_RELATION_NAME);
		const categoryNode = categoriesToken.find((el) => el.getType().get() === categoryType);
		if (!categoryNode) return [];

		return categoryNode.getChildren(AUTH_SERVICE_TOKEN_RELATION_NAME);
	}

	////////////////////////////////////////////////////////////////
	// Private helper methods for token management
	/////////////////////////////////////////////////////////////////

	private async _getUserTokensNode(): Promise<SpinalNode[]> {
		return this.getTokenByCategoryType(USER_TOKEN_CATEGORY_TYPE);
	}

	private async _getApplicationTokensNode(): Promise<SpinalNode[]> {
		return this.getTokenByCategoryType(APPLICATION_TOKEN_CATEGORY_TYPE);
	}

	private async _getCodeTokensNode(): Promise<SpinalNode[]> {
		return this.getTokenByCategoryType(CODE_TOKEN_CATEGORY_TYPE);
	}

	private _formatToken(token: SpinalNode) {
		return {
			id: token.getId().get(),
			type: token.getType().get(),
			name: token.getName().get(),
			token: token.info?.token?.get(),
			createdToken: token.info?.createdToken?.get(),
			expieredToken: token.info?.expieredToken?.get(),
			userId: token.info?.userId?.get(),
			userType: token.info?.userType?.get(),
			applicationId: token.info?.applicationId?.get(),
			actor: token.info?.actor?.get(),
			mustChangePassword: Boolean(token.info?.mustChangePassword?.get?.()),
			scope: readStoredJson<string[] | undefined>(token.info?.scope, undefined),
		};
	}

	private _getPlatformList(actor: string, client: Client, user: User) {
		if (actor === "application") {
			return ApplicationService.getInstance()._getAppPlatformsByClientId(client.client_id as string);
		} else {
			return UserService.getInstance().getUserPlatformList(user.id, client.id);
		}
	}

	private _getTokenCategoryType(actor: ITokenActor): string {
		switch (actor) {
			case "user":
				return USER_TOKEN_CATEGORY_TYPE;
			case "application":
			case "app":
				return APPLICATION_TOKEN_CATEGORY_TYPE;
			case "code":
				return CODE_TOKEN_CATEGORY_TYPE;
		}
	}

	private _getDefaultScopes(actor: ITokenActor): string[] {
		switch (actor) {
			case "user":
				return getUserScopes();
			case "application":
			case "app":
				return getApplicationScopes();
			case "code":
				return getCodeScopes();
		}
	}

	private _getTokenMetadata(tokenMetadata: any): any {
		if (!tokenMetadata?.info) return tokenMetadata;

		const readValue = (value: any) => value?.get?.() ?? value;
		return {
			actor: readValue(tokenMetadata.info.actor),
			userId: readValue(tokenMetadata.info.userId),
			applicationId: readValue(tokenMetadata.info.applicationId),
			mustChangePassword: Boolean(readValue(tokenMetadata.info.mustChangePassword)),
			createdToken: readValue(tokenMetadata.info.createdToken),
			expieredToken: readValue(tokenMetadata.info.expieredToken),
		};
	}

	private _getTokenExpirationTime(actor: ITokenActor, tokenData?: any): string {
		switch (actor) {
			case "user":
				return `${tokenData?.mustChangePassword ? getPasswordChangeTokenTtlSeconds() : getUserTokenTtlSeconds()}s`;
			case "application":
			case "app":
				return `${getApplicationTokenTtlSeconds()}s`;
			case "code":
				return `${getCodeTokenTtlSeconds()}s`;
		}
	}
}
