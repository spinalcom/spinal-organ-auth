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

import { randomBytes } from "crypto";
import { BROWSER_BINDING_CLAIM } from "../../security/browserBinding";
import { USER_LIST, AUTH_SERVICE_USER_RELATION_NAME, USER_TYPE, AUTH_SERVICE_RELATION_TYPE_PTR_LST, AUTH_SERVICE_USER_PROFILE_RELATION_NAME, PLATFORM_TYPE, AUTH_SERVICE_LOG_RELATION_NAME, EVENTS_NAMES, EVENTS_REQUEST_NAMES, USER_LOG_CATEGORY_NAME, ADMIN_LOG_CATEGORY_NAME, AUTH_ADMIN_NAME, SCOPES } from "../../constant";
import { SpinalContext, SpinalNode } from "spinal-env-viewer-graph-service";
import { OperationError } from "../../utilities/operation-error";
import { HttpStatusCode } from "../../utilities/http-status-code";
import { IUser, IUserCreationParams, IUserCreationResult, IUserPasswordResetResult, IUserUpdateParams, IAuthAdminUpdateParams, IUserLoginParams, IAuthAdminLoginParams, IUserType, IUserLogs, IUpdateUserPassword } from "./user.model";
import { IUserToken } from "../tokens/token.model";
import SpinalMiddleware from "../../spinalMiddleware";
import { LogsService } from "../logs/logService";
const bcrypt = require("bcrypt");
import { PlatformService } from "../platform/platformServices";
import { TokensService } from "../tokens/tokenService";
import { updateProfileRelations } from "../platform/profileRelations";
import { getPasswordChangeScopes, getUserScopes } from "../../scopes";
import { getPasswordPolicyError } from "./passwordPolicy";
import { getLoginSecurityConfig, LoginAttemptState, normalizeLoginAttemptState, registerFailedLogin } from "./loginAttemptPolicy";
import { validateUserCreationPayload, validateUserUpdatePayload } from "./userPayloadValidation";
import { generateInitialPassword } from "../../security/generatedCredentials";
import { applyAuthAdminPassword, AUTH_ADMIN_INITIAL_PASSWORD_FILE, writeInitialAuthAdminPassword } from "../../security/authAdminPassword";
import { requirePlatformProfile } from "../../security/platformProfileAccess";

// compared when the user does not exist, so that the answer takes the same time as for a known one
const UNKNOWN_USER_PASSWORD_HASH: Promise<string> = bcrypt.hash(randomBytes(32).toString("base64"), 10);

type ValidatedUserCreationParams = IUserCreationParams & { password: string; mustChangePassword: boolean };

type UserPlatformDetails = {
	platformId: string;
	platformName: string;
	idPlatformOfAdmin: any;
	userProfile: {
		userProfileAdminId: string;
		userProfileBosConfigId: any;
		userProfileName: string;
	};
};

/**
 * @export
 * @class UserService
 */
export class UserService {
	public context!: SpinalContext;

	static instance: UserService;

	private constructor() {}

	static getInstance(): UserService {
		if (!this.instance) {
			this.instance = new UserService();
		}

		return this.instance;
	}

	public async getProfile(platformId: string, profileIdBosConfig: string) {
		return PlatformService.getInstance().getUserProfile(platformId, profileIdBosConfig);
	}

	public async getUserListContext() {
		const graph = await SpinalMiddleware.getInstance().getGraph();
		return graph.getContext(USER_LIST);
	}

	public async createUserListContext() {
		const graph = await SpinalMiddleware.getInstance().getGraph();
		const context = new SpinalContext(USER_LIST);
		return graph.addContext(context);
	}

	public async createUser(userCreationParams: IUserCreationParams): Promise<IUserCreationResult> {
		userCreationParams = validateUserCreationPayload(userCreationParams);
		const initialPassword = generateInitialPassword();
		this._assertPasswordCoherence(initialPassword, userCreationParams.userName);
		const creationParams: ValidatedUserCreationParams = { ...userCreationParams, password: initialPassword, mustChangePassword: userCreationParams.mustChangePassword !== false };

		const [user] = await this.getUserNodes(userCreationParams.userName);

		if (user || (userCreationParams.userType === AUTH_ADMIN_NAME && userCreationParams.userName === AUTH_ADMIN_NAME)) {
			await LogsService.getInstance().createLog(user, USER_LOG_CATEGORY_NAME, EVENTS_NAMES.CREATE, EVENTS_REQUEST_NAMES.CREATE_NOT_VALID, "create a new user with this userName", { changedFields: ["userName"] });
			throw new OperationError("USERNAME_IS_ALREADY_USED", HttpStatusCode.FORBIDDEN);
		}

		const profiles: SpinalNode[] = [];
		// an administrator manages Auth only: no platform, so no profile
		if (this._isAdminType(userCreationParams.userType)) userCreationParams.platformList = [];
		for (const platform of userCreationParams.platformList || []) {
			const pro = await this.getProfile(platform.platformId, platform.userProfile.userProfileId);
			if (!pro) throw new OperationError("INVALID_PLATFORM_PROFILE", HttpStatusCode.BAD_REQUEST);
			profiles.push(pro);
		}

		const userNode = await this.createUserNode(creationParams);
		for (const profile of profiles) {
			await userNode.addChild(profile, AUTH_SERVICE_USER_PROFILE_RELATION_NAME, AUTH_SERVICE_RELATION_TYPE_PTR_LST);
		}

		await LogsService.getInstance().createLog(userNode, USER_LOG_CATEGORY_NAME, EVENTS_NAMES.CREATE, EVENTS_REQUEST_NAMES.CREATE_VALID, EVENTS_REQUEST_NAMES.CREATE_VALID, { changedFields: Object.keys(creationParams) });
		return { ...this._formatUser(userNode), initialPassword };
	}

	public async createUserNode(userCreationParams: ValidatedUserCreationParams) {
		const context = await this.getUserListContext();
		const userNode = new SpinalNode(userCreationParams.userName, USER_TYPE);

		const hash = await bcrypt.hash(userCreationParams.password, 10);
		const userInfo = this._generateUserAttributes(userCreationParams, hash);
		userNode.info.add_attr(userInfo);

		return context.addChildInContext(userNode, AUTH_SERVICE_USER_RELATION_NAME, AUTH_SERVICE_RELATION_TYPE_PTR_LST, context);
	}

	public async getUserByCredentials(userName: string, password: string, isAuthAdmin: boolean = false, trackLoginFailures: boolean = false, reportBlockedAccount: boolean = false): Promise<SpinalNode | null> {
		const user = await this._findUserByUserName(userName, isAuthAdmin);

		if (!user) {
			await bcrypt.compare(String(password ?? ""), await UNKNOWN_USER_PASSWORD_HASH);
			return null;
		}

		const valid = await bcrypt.compare(password, user.info.password.get());
		const blocked = this._isBlocked(user);
		if (!trackLoginFailures) return valid && !blocked ? user : null;

		const now = Date.now();
		const loginAttemptState = normalizeLoginAttemptState(this._getLoginAttemptState(user), now);
		// same answer to a good and a bad password: a lock told apart would confirm the good one
		if (loginAttemptState.lockedUntil > now) return null;

		if (!valid) {
			this._setLoginAttemptState(user, registerFailedLogin(loginAttemptState, getLoginSecurityConfig(), now));
			return null;
		}

		// a blocked account opens no session; it is only named to the one who knows its password
		if (blocked) {
			if (reportBlockedAccount) throw new OperationError("ACCOUNT_BLOCKED", HttpStatusCode.FORBIDDEN);
			return null;
		}

		this._resetLoginAttemptState(user);
		return user;
	}

	/** browserBinding: the hash of the secret kept by the browser the session is opened for */
	public async login(userLoginParams: IUserLoginParams, platformId?: string, browserBinding?: string): Promise<IUserToken> {
		const user = await this.getUserByCredentials(userLoginParams.userName, userLoginParams.password, false, true, true);

		if (!user) {
			await LogsService.getInstance().createLog(undefined as any, USER_LOG_CATEGORY_NAME, EVENTS_NAMES.CONNECTION, EVENTS_REQUEST_NAMES.USER_NOT_VALID, EVENTS_REQUEST_NAMES.USER_NOT_VALID);
			throw new OperationError("NOT_FOUND", HttpStatusCode.NOT_FOUND);
		}

		const mustChangePassword = Boolean(user.info?.mustChangePassword?.get?.());
		const scopes = mustChangePassword ? getPasswordChangeScopes() : this.getEffectiveUserScopes(user);
		const platformList = requirePlatformProfile(await this.getUserPlatformList(user, platformId), platformId);
		return this._openSession(user, platformList, platformId, scopes, browserBinding);
	}

	/**
	 * Checks that a user already signed in to another platform may use this one too, and returns the
	 * function that opens the session. No password is asked: the caller has checked the first session.
	 */
	public async preparePlatformSession(userId: string, platformId: string): Promise<(browserBinding: string) => Promise<IUserToken>> {
		const user = (await this.getUserNodes()).find((node) => node.getId().get() === userId);
		if (!user || this._isBlocked(user)) throw new OperationError("USER_SESSION_INVALID", HttpStatusCode.FORBIDDEN);
		if (user.info?.mustChangePassword?.get?.()) throw new OperationError("PASSWORD_CHANGE_REQUIRED", HttpStatusCode.FORBIDDEN);

		const platformList = requirePlatformProfile(await this.getUserPlatformList(user, platformId), platformId);
		return (browserBinding) => this._openSession(user, platformList, platformId, this.getEffectiveUserScopes(user), browserBinding);
	}

	private async _openSession(user: SpinalNode, platformList: UserPlatformDetails[], platformId: string | undefined, scopes: string[], browserBinding?: string): Promise<IUserToken> {
		const tokenData = { ...(await this._generateTokenData(platformList, user, platformId || "")), ...(browserBinding && { [BROWSER_BINDING_CLAIM]: browserBinding }) };
		const tokenNode = await TokensService.getInstance().createToken(user, tokenData, platformList, "user", scopes);

		await LogsService.getInstance().createLog(user, USER_LOG_CATEGORY_NAME, EVENTS_NAMES.CONNECTION, EVENTS_REQUEST_NAMES.LOGIN_VALID, EVENTS_REQUEST_NAMES.LOGIN_VALID);
		return this._getUserTokenResponse(tokenNode, user, platformList);
	}

	public async loginAuthAdmin(userLoginParams: IAuthAdminLoginParams, browserBinding?: string): Promise<IUserToken> {
		const user = await this.getUserByCredentials(userLoginParams.userName, userLoginParams.password, true, true, true);

		if (!user) {
			await LogsService.getInstance().createLog(undefined as any, ADMIN_LOG_CATEGORY_NAME, EVENTS_NAMES.CONNECTION, EVENTS_REQUEST_NAMES.CONNECTION_NOT_VALID, " Unknown AuthAdmin Password");
			throw new OperationError("NOT_FOUND", HttpStatusCode.NOT_FOUND);
		}

		// an administrator created or reset with a temporary password chooses a new one before any session
		if (user.info.userName?.get() !== AUTH_ADMIN_NAME && Boolean(user.info?.mustChangePassword?.get?.())) {
			if (!userLoginParams.newPassword) throw new OperationError("PASSWORD_CHANGE_REQUIRED", HttpStatusCode.FORBIDDEN);
			await this._setAdminPassword(user, userLoginParams.newPassword, userLoginParams.password);
		}

		const scopes = [SCOPES.authAdmin];
		const { password, failedLoginAttempts, lockedUntil, ...userInfo } = user.info?.get() || {};
		const tokenData = { userId: user.getId().get(), ...userInfo, isAuthAdmin: true, ...(browserBinding && { [BROWSER_BINDING_CLAIM]: browserBinding }) };
		const tokenNode = await TokensService.getInstance().createToken(user, tokenData, [], "user", scopes);
		await LogsService.getInstance().createLog(user, ADMIN_LOG_CATEGORY_NAME, EVENTS_NAMES.CONNECTION, EVENTS_REQUEST_NAMES.CONNECTION_VALID, " Connection Valid");

		return this._getUserTokenResponse(tokenNode, user);
	}

	public async getUserPlatformList(user: string | SpinalNode, platformId?: string) {
		if (typeof user === "string") {
			const users = await this.getUserNodes(user);
			user = users[0];
		}

		if (!user) return [];

		const platforms = await this._getUserPlatforms(user);
		const platformList = this._formatPlatForms(platforms);

		if (!platformId) return platformList;

		return platformList.filter((el) => el.platformId === platformId);
	}

	/////////////////////////////////////

	public async getUsers(): Promise<IUser[]> {
		try {
			const users = (await this.getUserNodes()).filter((user) => user.info.userName?.get() !== AUTH_ADMIN_NAME);
			const promises = users.map(async (user) => {
				const platforms = await this._getUserPlatforms(user);
				return this._formatUser(user, platforms);
			});

			const usersObjectList = await Promise.all(promises);

			return usersObjectList;
		} catch (error) {
			return [];
		}
	}

	public async getUser(id: string): Promise<IUser> {
		const [user] = await this.getUserNodes(id);
		if (!user) throw new OperationError("NOT_FOUND", HttpStatusCode.NOT_FOUND);

		const platforms = await this._getUserPlatforms(user);
		return this._formatUser(user, platforms);
	}

	public async getUserInfoByToken(token: string) {
		try {
			const decoded = await TokensService.getInstance().verifyToken(token, undefined, "user");
			const userInfo = decoded.userInfo;
			if (userInfo) return userInfo;
		} catch (error) {}

		throw new OperationError("NOT_FOUND", HttpStatusCode.NOT_FOUND);
	}

	public async updateUser(userId: string, requestBody: IUserUpdateParams): Promise<IUser> {
		requestBody = validateUserUpdatePayload(requestBody);
		const users = await this.getUserNodes();
		const user = users.find((user) => user.getId().get() === userId);

		if (!user) {
			await LogsService.getInstance().createLog(undefined, USER_LOG_CATEGORY_NAME, EVENTS_NAMES.EDIT, EVENTS_REQUEST_NAMES.EDIT_NOT_VALID, EVENTS_REQUEST_NAMES.EDIT_NOT_VALID, { changedFields: Object.keys(requestBody) });
			throw new OperationError("NOT_FOUND", HttpStatusCode.NOT_FOUND);
		}

		const { userName } = user.info.get();

		if (userName === AUTH_ADMIN_NAME) {
			await LogsService.getInstance().createLog(user, USER_LOG_CATEGORY_NAME, EVENTS_NAMES.EDIT, EVENTS_REQUEST_NAMES.EDIT_NOT_VALID, "modify this user with a username that is not authorized");
			throw new OperationError("UNAUTHORIZED ROLE", HttpStatusCode.FORBIDDEN);
		}

		const duplicateUserName = requestBody.userName && requestBody.userName !== userName && users.some((candidate) => candidate.getId().get() !== userId && candidate.info.userName?.get() === requestBody.userName);
		if (duplicateUserName) {
			await LogsService.getInstance().createLog(user, USER_LOG_CATEGORY_NAME, EVENTS_NAMES.EDIT, EVENTS_REQUEST_NAMES.EDIT_NOT_VALID, "modify this user with a username that already exists");
			throw new OperationError("USERNAME_IS_ALREADY_USED", HttpStatusCode.FORBIDDEN);
		}

		const keys: (keyof IUserUpdateParams)[] = ["userName", "userType", "email", "telephone", "info"];

		for (const key of keys) {
			const value = requestBody[key];
			if (value !== undefined && value !== null) {
				if (user.info[key]?.set) user.info[key].set(value);
				else user.info.add_attr(key, value);
				if (key === "userName") user.info.name.set(value);
			}
		}

		if (typeof requestBody.mustChangePassword === "boolean") {
			const wasRequired = Boolean(user.info.mustChangePassword?.get?.());
			if (user.info.mustChangePassword) user.info.mustChangePassword.set(requestBody.mustChangePassword);
			else user.info.add_attr("mustChangePassword", requestBody.mustChangePassword);
			// newly required: the sessions opened without it end; already required, they are left as they are
			if (requestBody.mustChangePassword && !wasRequired) await TokensService.getInstance().revokeUserTokens(user.getId().get());
		}

		const oldUserProfileList = await user.getChildren(AUTH_SERVICE_USER_PROFILE_RELATION_NAME);
		if (this._isAdmin(user)) {
			// an administrator manages Auth only: the profiles of the platforms no longer apply
			for (const profile of oldUserProfileList) await user.removeChild(profile, AUTH_SERVICE_USER_PROFILE_RELATION_NAME, AUTH_SERVICE_RELATION_TYPE_PTR_LST);
		} else if (requestBody.platformList !== undefined) {
			const graph = await SpinalMiddleware.getInstance().getGraph();
			await updateProfileRelations(graph, user, oldUserProfileList, requestBody.platformList, AUTH_SERVICE_USER_PROFILE_RELATION_NAME, (platform) => platform.userProfile.userProfileAdminId || "");
		}

		const platformList = await this._getUserPlatforms(user);

		await LogsService.getInstance().createLog(user, USER_LOG_CATEGORY_NAME, EVENTS_NAMES.EDIT, EVENTS_REQUEST_NAMES.EDIT_VALID, EVENTS_REQUEST_NAMES.EDIT_VALID, { changedFields: Object.keys(requestBody) });
		return this._formatUser(user, platformList);
	}

	/**
	 * updateUserPassword
	 */
	public async updateUserPassword(userName: string, requestBody: IUpdateUserPassword, allowAuthAdminPassword: boolean = false) {
		this._assertPasswordCoherence(requestBody.newPassword, userName);

		const itsComeFromAuthAdmin = Boolean(requestBody.authAdminPassword);
		let userFound: SpinalNode | null | undefined;

		if (itsComeFromAuthAdmin) {
			if (!allowAuthAdminPassword) throw new OperationError("UNAUTHORIZED ROLE", HttpStatusCode.FORBIDDEN);
			const authUser = await this.getUserByCredentials(AUTH_ADMIN_NAME, requestBody.authAdminPassword || "", true, true, true);
			if (!authUser) throw new OperationError("ERROR_PASSWORD", HttpStatusCode.FORBIDDEN);
			const users = await this.getUserNodes(userName);
			userFound = users[0];
		} else {
			userFound = await this.getUserByCredentials(userName, requestBody.userLastPassword || "", false, true, true);
		}

		if (!userFound) throw new OperationError("ERROR_PASSWORD", HttpStatusCode.FORBIDDEN);

		if (!itsComeFromAuthAdmin && requestBody.newPassword === requestBody.userLastPassword) throw new OperationError("PASSWORD_REUSED", HttpStatusCode.BAD_REQUEST);

		const newPassword = await bcrypt.hash(requestBody.newPassword, 10);
		userFound.info.password.set(newPassword);
		this._resetLoginAttemptState(userFound);

		if (userFound.info.mustChangePassword) userFound.info.mustChangePassword.set(itsComeFromAuthAdmin);
		else userFound.info.add_attr("mustChangePassword", itsComeFromAuthAdmin);
		await TokensService.getInstance().revokeUserTokens(userFound.getId().get());

		await LogsService.getInstance().createLog(userFound, USER_LOG_CATEGORY_NAME, EVENTS_NAMES.EDIT, EVENTS_REQUEST_NAMES.EDIT_VALID, "password changed", { changedFields: ["password", "mustChangePassword"] });
		return this._formatUser(userFound);
	}

	public async resetUserPassword(userId: string): Promise<IUserPasswordResetResult> {
		const users = await this.getUserNodes();
		const user = users.find((candidate) => candidate.getId().get() === userId);
		if (!user || user.info.userName?.get() === AUTH_ADMIN_NAME) {
			throw new OperationError("NOT_FOUND", HttpStatusCode.NOT_FOUND);
		}

		const userName = user.info.userName.get();
		const temporaryPassword = generateInitialPassword();
		this._assertPasswordCoherence(temporaryPassword, userName);
		user.info.password.set(await bcrypt.hash(temporaryPassword, 10));
		this._resetLoginAttemptState(user);
		if (user.info.mustChangePassword) user.info.mustChangePassword.set(true);
		else user.info.add_attr("mustChangePassword", true);
		await TokensService.getInstance().revokeUserTokens(user.getId().get());

		await LogsService.getInstance().createLog(user, USER_LOG_CATEGORY_NAME, EVENTS_NAMES.EDIT, EVENTS_REQUEST_NAMES.EDIT_VALID, "temporary password generated", { changedFields: ["password", "mustChangePassword"] });
		return { userName, temporaryPassword };
	}

	/** blocks or unblocks a user; blocking also ends its sessions (tokens and refresh tokens) */
	public async setUserBlocked(userId: string, blocked: boolean, actorUserId?: string): Promise<IUser> {
		const users = await this.getUserNodes();
		const user = users.find((candidate) => candidate.getId().get() === userId);
		if (!user || user.info.userName?.get() === AUTH_ADMIN_NAME) throw new OperationError("NOT_FOUND", HttpStatusCode.NOT_FOUND);
		if (blocked && actorUserId && actorUserId === userId) throw new OperationError("CANNOT_BLOCK_YOURSELF", HttpStatusCode.BAD_REQUEST);

		if (user.info.blocked?.set) user.info.blocked.set(blocked);
		else user.info.add_attr("blocked", blocked);
		if (blocked) await TokensService.getInstance().revokeUserTokens(userId);

		await LogsService.getInstance().createLog(user, USER_LOG_CATEGORY_NAME, EVENTS_NAMES.EDIT, EVENTS_REQUEST_NAMES.EDIT_VALID, blocked ? "user blocked" : "user unblocked", { changedFields: ["blocked"] });
		return this._formatUser(user, await this._getUserPlatforms(user));
	}

	public async deleteUser(userId: string): Promise<void> {
		const [userFound] = await this.getUserNodes(userId);
		if (!userFound) throw new OperationError("NOT_FOUND", HttpStatusCode.NOT_FOUND);

		await LogsService.getInstance().createLog(userFound, USER_LOG_CATEGORY_NAME, EVENTS_NAMES.DELETE, EVENTS_REQUEST_NAMES.DELETE_VALID, EVENTS_REQUEST_NAMES.DELETE_VALID);
		await userFound.removeFromGraph();
	}

	async createAuthAdmin(): Promise<IUser> {
		try {
			const password = generateInitialPassword();
			this._assertPasswordCoherence(password, AUTH_ADMIN_NAME);
			const hash = await bcrypt.hash(password, 10);

			const authAdminNode = new SpinalNode(AUTH_ADMIN_NAME, USER_TYPE);
			authAdminNode.info.add_attr({
				userName: AUTH_ADMIN_NAME,
				password: hash,
				email: "",
				telephone: "",
				info: "",
				mustChangePassword: false,
				failedLoginAttempts: 0,
				lockedUntil: 0,
				userType: IUserType.authAdmin,
				scope: [SCOPES.authAdmin],
			});

			const context = await this.getUserListContext();
			await context.addChildInContext(authAdminNode, AUTH_SERVICE_USER_RELATION_NAME, AUTH_SERVICE_RELATION_TYPE_PTR_LST, context);
			writeInitialAuthAdminPassword(password);
			console.log(`Auth administrator created; its initial password is in ${AUTH_ADMIN_INITIAL_PASSWORD_FILE}`);

			await LogsService.getInstance().createLog(authAdminNode, ADMIN_LOG_CATEGORY_NAME, EVENTS_NAMES.CREATE, EVENTS_REQUEST_NAMES.CREATE_VALID, EVENTS_REQUEST_NAMES.CREATE_VALID, { changedFields: ["userName", "password"] });
			return authAdminNode.info.get();
		} catch (error) {
			await LogsService.getInstance().createLog(undefined as any, ADMIN_LOG_CATEGORY_NAME, EVENTS_NAMES.CREATE, EVENTS_REQUEST_NAMES.CREATE_NOT_VALID, EVENTS_REQUEST_NAMES.CREATE_NOT_VALID);
			throw new OperationError("NOT_CREATED", HttpStatusCode.BAD_REQUEST);
		}
	}

	public async updateAuthAdmin(requestBody: IAuthAdminUpdateParams): Promise<IUser> {
		if (!requestBody.newPassword) throw new OperationError("NEW_PASSWORD_REQUIRED", HttpStatusCode.BAD_REQUEST);
		this._assertPasswordCoherence(requestBody.newPassword, requestBody.userName);

		const user = await this._findUserByUserName(requestBody.userName, true);
		if (!user) {
			await LogsService.getInstance().createLog(user as any, ADMIN_LOG_CATEGORY_NAME, EVENTS_NAMES.EDIT, EVENTS_REQUEST_NAMES.EDIT_NOT_VALID, EVENTS_REQUEST_NAMES.EDIT_NOT_VALID);
			throw new OperationError("NOT_FOUND", HttpStatusCode.NOT_FOUND);
		}

		// counted like a login: the lockout also protects this comparison
		const valid = await this.getUserByCredentials(requestBody.userName, requestBody.oldPassword, true, true);

		if (!valid) {
			await LogsService.getInstance().createLog(user, ADMIN_LOG_CATEGORY_NAME, EVENTS_NAMES.EDIT, EVENTS_REQUEST_NAMES.EDIT_NOT_VALID, "invalid old password");
			throw new OperationError("ERROR_PASSWORD", HttpStatusCode.FORBIDDEN);
		}

		if (requestBody.newPassword === requestBody.oldPassword) throw new OperationError("PASSWORD_REUSED", HttpStatusCode.BAD_REQUEST);
		if (user.info.userName?.get() === AUTH_ADMIN_NAME) await applyAuthAdminPassword(user, requestBody.newPassword);
		else await this._setAdminPassword(user, requestBody.newPassword, requestBody.oldPassword);
		await TokensService.getInstance().revokeUserTokens(user.getId().get());

		const keys: (keyof IAuthAdminUpdateParams)[] = ["email", "telephone", "info"];

		for (const key of keys) {
			const element = requestBody[key];
			if (!element) continue;
			if (user.info[key]?.set) user.info[key].set(element);
			else user.info.add_attr(key, element);
		}

		await LogsService.getInstance().createLog(user, ADMIN_LOG_CATEGORY_NAME, EVENTS_NAMES.EDIT, EVENTS_REQUEST_NAMES.EDIT_VALID, EVENTS_REQUEST_NAMES.EDIT_VALID, { changedFields: ["userName", "password", "email", "telephone", "info"] });
		return this._formatUser(user);
	}

	public async getAuthAdmin(): Promise<IUser> {
		const [user] = await this.getUserNodes(AUTH_ADMIN_NAME);
		if (user) return this._formatUser(user);

		throw new OperationError("NOT_FOUND", HttpStatusCode.NOT_FOUND);
	}

	public async getInfoToken(tokenParam: string) {
		return TokensService.getInstance().getTokenInfo(tokenParam);
	}

	public async userProfilesList() {
		return [];
	}

	public async getRoles(): Promise<{ name: string }[]> {
		return [{ name: "Super User" }, { name: "Simple User" }];
	}

	public async getUserLogs(id: string): Promise<IUserLogs[]> {
		try {
			const [platform] = await this.getUserNodes(id);
			const logs = await platform.getChildren(AUTH_SERVICE_LOG_RELATION_NAME);
			return Promise.all(logs.map((log) => LogsService.getInstance().formatLog(log)));
		} catch (error) {
			throw new OperationError("NOT_FOUND", HttpStatusCode.NOT_FOUND);
		}
	}

	public async getUserNodes(userId?: string): Promise<SpinalNode[]> {
		const context = await this.getUserListContext();
		const users = await context.getChildren(AUTH_SERVICE_USER_RELATION_NAME);
		if (!userId) return users;

		return users.filter((user) => user.info.userName?.get() === userId || user.getId().get() === userId);
	}

	public ensureUserScopes(users: SpinalNode[]): number {
		let updated = 0;
		for (const user of users) {
			const isAuthAdmin = user.info?.userName?.get?.() === AUTH_ADMIN_NAME;
			const requiredScopes = isAuthAdmin ? [SCOPES.authAdmin] : getUserScopes();
			const currentScopes = this._readScopes(user.info?.scope?.get?.());
			const mergedScopes = Array.from(new Set([...currentScopes, ...requiredScopes]));

			if (mergedScopes.length === currentScopes.length && mergedScopes.every((scope, index) => scope === currentScopes[index])) continue;
			if (user.info.scope?.set) user.info.scope.set(mergedScopes);
			else user.info.add_attr("scope", mergedScopes);
			updated += 1;
		}
		return updated;
	}

	private _isBlocked(user: SpinalNode): boolean {
		return Boolean(user.info?.blocked?.get?.());
	}

	private _isAdminType(userType: unknown): boolean {
		return userType === IUserType["Super User"];
	}

	private _isAdmin(user: SpinalNode): boolean {
		return this._isAdminType(user.info?.userType?.get?.());
	}

	private async _getUserPlatforms(user: SpinalNode): Promise<{ platform: SpinalNode | undefined; profile: SpinalNode }[]> {
		if (this._isAdmin(user)) return []; // an administrator has access to Auth only
		const profiles = await this._getUserProfile(user);
		const promises = profiles.map(async (profile) => ({
			profile,
			platform: await this._getPlatFormByProfile(profile),
		}));

		return Promise.all(promises);
	}

	private _getUserProfile(application: SpinalNode): Promise<SpinalNode[]> {
		return application.getChildren(AUTH_SERVICE_USER_PROFILE_RELATION_NAME);
	}

	private async _getPlatFormByProfile(profileNode: SpinalNode): Promise<SpinalNode | undefined> {
		const parents = await profileNode.getParents(AUTH_SERVICE_USER_PROFILE_RELATION_NAME);
		for (const parent of parents) {
			if (parent.getType().get() === PLATFORM_TYPE) {
				return parent;
			}
		}
	}

	private _formatUser(userNode: SpinalNode<any>, platformList?: any[]): IUser {
		return {
			id: userNode.getId()?.get(),
			type: userNode.getType()?.get(),
			name: userNode.getName()?.get(),
			userName: userNode.info?.userName?.get(),
			// password: userNode.info.password.get(),
			email: userNode.info?.email?.get(),
			telephone: userNode.info?.telephone?.get(),
			info: userNode.info?.info?.get(),
			mustChangePassword: Boolean(userNode.info?.mustChangePassword?.get?.()),
			blocked: this._isBlocked(userNode),
			userType: userNode.info?.userType?.get(),
			...((platformList && { platformList: this._formatPlatForms(platformList) }) as any),
		};
	}

	private _formatPlatForms(platformList: { platform: SpinalNode | undefined; profile: SpinalNode }[]) {
		return platformList.map(({ platform, profile }) => ({
			platformId: platform?.getId().get() || "",
			platformName: platform?.getName().get() || "",
			idPlatformOfAdmin: platform?.info.idPlatformOfAdmin?.get(),
			userProfile: {
				userProfileAdminId: profile?.getId().get() || "",
				userProfileBosConfigId: profile?.info?.userProfileId?.get(),
				userProfileName: profile?.getName().get() || "",
			},
		}));
	}

	private _generateUserAttributes(userCreationParams: ValidatedUserCreationParams, hash: any): { [nameAttr: string]: any } {
		return {
			userType: userCreationParams.userType,
			userName: userCreationParams.userName,
			email: userCreationParams.email,
			telephone: userCreationParams.telephone,
			info: userCreationParams.info,
			mustChangePassword: userCreationParams.mustChangePassword ?? true,
			failedLoginAttempts: 0,
			lockedUntil: 0,
			password: hash,
			scope: getUserScopes(),
		};
	}

	private getEffectiveUserScopes(user: SpinalNode): string[] {
		const scopes = this._readScopes(user.info?.scope?.get?.());
		return scopes.length > 0 ? scopes : getUserScopes();
	}

	private _readScopes(value: unknown): string[] {
		if (Array.isArray(value)) return value.filter((scope): scope is string => typeof scope === "string" && scope.length > 0);
		if (typeof value === "string") return value.split(" ").map((scope) => scope.trim()).filter(Boolean);
		return [];
	}

	private async _generateTokenData(platformList: UserPlatformDetails[], user: SpinalNode, platformId: string) {
		let platform;
		if (platformList.length === 1) platform = platformList[0];

		const tokenData = {
			userId: user.getId().get(),
			userName: user.info.userName.get(),
			mustChangePassword: Boolean(user.info?.mustChangePassword?.get?.()),
			platformId,
			...(platform && {
				profile: {
					userProfileName: platform.userProfile.userProfileName,
					userProfileBosConfigId: platform.userProfile.userProfileBosConfigId,
				},

				userInfo: await this.getUser(user.getId().get()),
			}),
			...(!platform && { platformList }),
		};
		return tokenData;
	}

	private async _findUserByUserName(userName: string, isAuthAdmin?: boolean): Promise<SpinalNode | undefined> {
		const users = await this.getUserNodes();
		const user = users.find((user) => user.info.userName.get() === userName);
		if (!user) return undefined;

		// authAdmin and the administrator users sign in to Auth only (loginAuthAdmin), never to a platform
		const isAdministrator = userName === AUTH_ADMIN_NAME || this._isAdmin(user);
		if (Boolean(isAuthAdmin) !== isAdministrator) return undefined;
		return user;
	}

	private _getUserTokenResponse(tokenNode: SpinalNode<any>, user: SpinalNode<any>, platformList?: UserPlatformDetails[]): IUserToken {
		return {
			name: tokenNode.getName().get(),
			type: tokenNode.getType().get(),
			token: tokenNode.info.token.get(),
			createdToken: tokenNode.info.createdToken.get(),
			expieredToken: tokenNode.info.expieredToken.get(),
			userId: user.getId().get(),
			userType: user.info.userType.get(),
			platformList: platformList || [],
		};
	}

	/** new password of an administrator user, after the check of the current one */
	private async _setAdminPassword(user: SpinalNode, newPassword: string, currentPassword: string): Promise<void> {
		const userName = user.info.userName.get();
		this._assertPasswordCoherence(newPassword, userName);
		if (newPassword === currentPassword) throw new OperationError("PASSWORD_REUSED", HttpStatusCode.BAD_REQUEST);
		user.info.password.set(await bcrypt.hash(newPassword, 10));
		if (user.info.mustChangePassword) user.info.mustChangePassword.set(false);
		else user.info.add_attr("mustChangePassword", false);
		await LogsService.getInstance().createLog(user, ADMIN_LOG_CATEGORY_NAME, EVENTS_NAMES.EDIT, EVENTS_REQUEST_NAMES.EDIT_VALID, "password changed", { changedFields: ["password", "mustChangePassword"] });
	}

	private _assertPasswordCoherence(password: unknown, userName?: string): void {
		const policyError = getPasswordPolicyError(password, userName);
		if (policyError) throw new OperationError(policyError, HttpStatusCode.BAD_REQUEST);
	}

	private _getLoginAttemptState(user: SpinalNode): LoginAttemptState {
		return {
			failedLoginAttempts: Number(user.info?.failedLoginAttempts?.get?.() || 0),
			lockedUntil: Number(user.info?.lockedUntil?.get?.() || 0),
		};
	}

	private _setLoginAttemptState(user: SpinalNode, state: LoginAttemptState): void {
		for (const [key, value] of Object.entries(state)) {
			if (user.info[key]) user.info[key].set(value);
			else user.info.add_attr(key, value);
		}
	}

	private _resetLoginAttemptState(user: SpinalNode): void {
		this._setLoginAttemptState(user, { failedLoginAttempts: 0, lockedUntil: 0 });
	}

}
