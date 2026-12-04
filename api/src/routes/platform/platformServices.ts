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

import { PLATFORM_LIST, AUTH_SERVICE_PLATFORM_RELATION_NAME, PLATFORM_TYPE, AUTH_SERVICE_RELATION_TYPE_PTR_LST, REGISTER_KEY_TYPE, AUTH_SERVICE_INFO_ADMIN_RELATION_NAME, INFO_ADMIN, AUTH_SERVICE_APP_PROFILE_RELATION_NAME, AUTH_SERVICE_USER_PROFILE_RELATION_NAME, AUTH_SERVICE_LOG_RELATION_NAME, EVENTS_NAMES, EVENTS_REQUEST_NAMES, PLATFORM_LOG_CATEGORY_NAME, CONNECTION_METHODS, PLATFORM_TO_LOGIN_SERVER } from "../../constant";
import { SPINAL_RELATION_PTR_LST_TYPE, SpinalContext, SpinalNode } from "spinal-env-viewer-graph-service";
import { OperationError } from "../../utilities/operation-error";
import { HttpStatusCode } from "../../utilities/http-status-code";
import { IPlatform, IPlatformCreateRequest, IPlatformCreationResult, IPlatformSecretRotationResult, IPlatformUpdateParams, statusPlatform, IRegisterParams, IRegisterKeyObject, IPlatformLogs, ISAMLAuthenticationInfo, IOAuthAuthenticationInfo, ILocalAuthenticationInfo } from "./platform.model";
import SpinalMiddleware from "../../spinalMiddleware";
import { ProfileServices } from "./profileServices";
import { deleteProfileAndUnlinkAssignments, unlinkCodeProfilesForPlatform } from "./profileCleanup";
import { OrganService } from "../organ/organService";
import SpinalUniqueCodeService from "../uniqueCode/codeService";
import jwt = require("jsonwebtoken");
import { LogsService } from "../logs/logService";
import { TokensService } from "../tokens/tokenService";
const { setEnvValue } = require("../../../writeToenvFile");
import { isLocalAuthenticationInfo, isOAuthAuthenticationInfo, isSAMLAuthenticationInfo } from "./utils";
import loginService from "../loginServer/loginServerService";
import axios from "axios";
import { validatePlatformCreationPayload, validatePlatformUpdatePayload } from "./platformPayloadValidation";
import { generateClientId, generateClientSecret } from "../../security/generatedCredentials";
const bcrypt = require("bcrypt");

export class PlatformService {
	static instance: PlatformService;
	public platFormContext: SpinalContext | null = null;
	public registerKeyContext: SpinalContext | null = null;

	private constructor() {}

	public static getInstance(): PlatformService {
		if (!this.instance) this.instance = new PlatformService();
		return PlatformService.instance;
	}

	public async getContext(): Promise<SpinalContext> {
		const graph = await SpinalMiddleware.getInstance().getGraph();
		return graph.getContext(PLATFORM_LIST);
	}

	public async createContext() {
		const graph = await SpinalMiddleware.getInstance().getGraph();
		const context = new SpinalContext(PLATFORM_LIST);
		return graph.addContext(context);
	}

	public async getAppProfile(platformId: string, profileIdBosConfig: string) {
		const [platform] = await this.getPlatformsNodes(platformId);
		if (!platform) return;

		const appProfiles = await platform.getChildren(AUTH_SERVICE_APP_PROFILE_RELATION_NAME);
		return appProfiles.find((profile) => profile.info.appProfileId.get() === profileIdBosConfig);
	}

	public async getUserProfile(platformId: string, profileIdBosConfig: string, useName: boolean = false) {
		const [platform] = await this.getPlatformsNodes(platformId);
		if (!platform) return;

		const appProfiles = await platform.getChildren(AUTH_SERVICE_USER_PROFILE_RELATION_NAME);
		return appProfiles.find((profile) => {
			if (profile.info.userProfileId.get() === profileIdBosConfig) return true;
			if (useName && profile.getName().get() === profileIdBosConfig) return true;

			return false;
		});
	}

	public async createPlateform(platformCreationParms: IPlatformCreateRequest): Promise<IPlatformCreationResult> {
		try {
			platformCreationParms = validatePlatformCreationPayload(platformCreationParms);
			if (platformCreationParms.loginServerIds === undefined) {
				platformCreationParms.loginServerIds = [loginService.getLocalServer().getId().get()];
			}
			const clientId = generateClientId();
			const clientSecret = generateClientSecret();
			const creationParams = { ...platformCreationParms, clientId, clientSecret: await bcrypt.hash(clientSecret, 10) };
			await this._assertPlatformUniqueness(creationParams);
			await this._assertLoginServersExist(platformCreationParms.loginServerIds);
			const _platformCreationParms = this._formatPlatformCreationParams(creationParams);

			// const isValid = this._verifyAuthInfo(platformCreationParms.authentication_method, platformCreationParms.authentication_info);

			// if (!isValid) throw new OperationError("connection info format is invalid", HttpStatusCode.BAD_REQUEST);

			const context = await this.getContext();

			const plateformNode = new SpinalNode(_platformCreationParms.name, PLATFORM_TYPE);

			for (const [key, value] of Object.entries(_platformCreationParms)) {
				if (plateformNode.info[key]) plateformNode.info[key].set(value);
				else plateformNode.info.add_attr(key, value);
			}

			const res = await context.addChildInContext(plateformNode, AUTH_SERVICE_PLATFORM_RELATION_NAME, AUTH_SERVICE_RELATION_TYPE_PTR_LST, context);
			await this.addLoginServerToPlatform(res, platformCreationParms.loginServerIds);
			await LogsService.getInstance().createLog(res, PLATFORM_LOG_CATEGORY_NAME, EVENTS_NAMES.REGISTER, EVENTS_REQUEST_NAMES.REGISTER_VALID, EVENTS_REQUEST_NAMES.REGISTER_VALID, { changedFields: Object.keys(platformCreationParms) });

			return { ...this._formatPlatform(res), clientSecret };
		} catch (error) {
			await LogsService.getInstance().createLog(undefined, PLATFORM_LOG_CATEGORY_NAME, EVENTS_NAMES.REGISTER, EVENTS_REQUEST_NAMES.REGISTER_NOT_VALID, EVENTS_REQUEST_NAMES.REGISTER_NOT_VALID);
			if (error instanceof OperationError) throw error;
			throw new OperationError("NOT_CREATED", HttpStatusCode.BAD_REQUEST);
		}
	}

	public async getPlateforms(): Promise<IPlatform[]> {
		const platforms = await this.getPlatformsNodes();

		return Promise.all(platforms.map(async (platform) => {
			const [userProfiles, appProfiles, loginServers] = await Promise.all([
				platform.getChildren(AUTH_SERVICE_USER_PROFILE_RELATION_NAME),
				platform.getChildren(AUTH_SERVICE_APP_PROFILE_RELATION_NAME),
				platform.getChildren(PLATFORM_TO_LOGIN_SERVER),
			]);
			return {
				...this._formatPlatform(platform),
				userProfiles: userProfiles.length,
				appProfiles: appProfiles.length,
				loginServers: loginServers.length,
			};
		}));
	}

	public async getPlateform(id: string): Promise<IPlatform> {
		const platforms = await this.getPlatformsNodes();
		const found = platforms.find((platform) => platform.getId().get() === id);

		if (!found) throw new OperationError("NOT_FOUND", HttpStatusCode.NOT_FOUND);

		return this._formatPlatform(found);
	}

	public async getPlateformByClientId(clientId: string): Promise<SpinalNode> {
		const platforms = await this.getPlatformsNodes();
		const found = platforms.find((platform) => platform.info.clientId?.get() === clientId);

		if (!found) throw new OperationError("NOT_FOUND", HttpStatusCode.NOT_FOUND);

		return found;
	}

	public async getPlateformByApiUrl(apiUrl: string): Promise<SpinalNode | undefined> {
		const platforms = await this.getPlatformsNodes();
		const found = platforms.find((platform) => {
			return platform.info.redirectUrl?.get().includes(apiUrl) || platform.info.url?.get().includes(apiUrl) || platform.info.updateUrl?.get().includes(apiUrl);
		});

		return found;
	}

	public async updatePlateform(id: string, requestBody: IPlatformUpdateParams): Promise<IPlatform> {
		const [platform] = await this.getPlatformsNodes(id);
		if (!platform) throw new OperationError("NOT_FOUND", HttpStatusCode.NOT_FOUND);
		requestBody = validatePlatformUpdatePayload(requestBody);
		await this._assertPlatformUpdateUniqueness(id, requestBody);
		await this._assertLoginServersExist(requestBody.loginServerIds);

		for (const [key, value] of Object.entries(requestBody)) {
			if (key !== "loginServerIds" && value !== undefined) {
				if (platform.info[key]) platform.info[key].set(value);
				else platform.info.add_attr(key, value);
			}
		}

		if (requestBody.loginServerIds) {
			await this.editLoginServerLink(platform, requestBody.loginServerIds);
		}

		await LogsService.getInstance().createLog(platform, PLATFORM_LOG_CATEGORY_NAME, EVENTS_NAMES.EDIT, EVENTS_REQUEST_NAMES.EDIT_VALID, EVENTS_REQUEST_NAMES.EDIT_VALID, { changedFields: Object.keys(requestBody) });
		return this._formatPlatform(platform);
	}

	public async rotateClientSecret(platformId: string): Promise<IPlatformSecretRotationResult> {
		const [platform] = await this.getPlatformsNodes(platformId);
		if (!platform) throw new OperationError("NOT_FOUND", HttpStatusCode.NOT_FOUND);

		const clientSecret = generateClientSecret();
		platform.info.clientSecret.set(await bcrypt.hash(clientSecret, 10));
		await LogsService.getInstance().createLog(platform, PLATFORM_LOG_CATEGORY_NAME, EVENTS_NAMES.EDIT, EVENTS_REQUEST_NAMES.EDIT_VALID, "client secret rotated", { changedFields: ["clientSecret"] });
		return { clientId: platform.info.clientId.get(), clientSecret };
	}

	public async deletePlatform(id: string): Promise<void> {
		const [platform] = await this.getPlatformsNodes(id);

		if (platform) {
			await LogsService.getInstance().createLog(platform, PLATFORM_LOG_CATEGORY_NAME, EVENTS_NAMES.DELETE, EVENTS_REQUEST_NAMES.DELETE_VALID, EVENTS_REQUEST_NAMES.DELETE_VALID);
			const codes = await SpinalUniqueCodeService.getInstance().getAllCodes();
			unlinkCodeProfilesForPlatform(String(platform.getId().get()), codes);

			const [userProfiles, appProfiles] = await Promise.all([
				platform.getChildren(AUTH_SERVICE_USER_PROFILE_RELATION_NAME),
				platform.getChildren(AUTH_SERVICE_APP_PROFILE_RELATION_NAME),
			]);
			for (const profile of [...userProfiles, ...appProfiles]) {
				await deleteProfileAndUnlinkAssignments(profile, codes);
			}

			return platform.removeFromGraph();
		}

		await LogsService.getInstance().createLog(undefined, PLATFORM_LOG_CATEGORY_NAME, EVENTS_NAMES.DELETE, EVENTS_REQUEST_NAMES.DELETE_NOT_VALID, EVENTS_REQUEST_NAMES.DELETE_NOT_VALID);
		throw new OperationError("NOT_FOUND", HttpStatusCode.NOT_FOUND);
	}

	public async updatePlatformToken(platformCredential: { clientId: string; token: string }): Promise<string> {
		const client = await this.getPlatformByClientId(platformCredential.clientId);
		const lastToken = client?.info?.TokenBosAdmin?.get();

		if (lastToken !== platformCredential.token) throw new OperationError("UNAUTHORIZED", HttpStatusCode.UNAUTHORIZED);

		const token = this.generateTokenBosAdmin(client?.getName()?.get());
		client?.info?.mod_attr("TokenBosAdmin", token);
		await LogsService.getInstance().createLog(client, PLATFORM_LOG_CATEGORY_NAME, EVENTS_NAMES.UPDATE_TOKEN, EVENTS_REQUEST_NAMES.UPDATE_TOKEN_VALID, "platform token updated", { changedFields: ["TokenBosAdmin"] });
		return token;
	}

	public async getRegisterKeyContext(): Promise<SpinalContext> {
		const graph = await SpinalMiddleware.getInstance().getGraph();
		return graph.getContext(INFO_ADMIN);
	}

	public async createRegisterKeyContext(): Promise<SpinalContext> {
		const graph = await SpinalMiddleware.getInstance().getGraph();
		const context = new SpinalContext(INFO_ADMIN);
		return graph.addContext(context);
	}

	public async createRegisterKeyNode(): Promise<IRegisterKeyObject> {
		const context = await this.getRegisterKeyContext();

		const regesterKeyNode = new SpinalNode("registerKey", REGISTER_KEY_TYPE);
		regesterKeyNode.info.add_attr("value", this.generateRegisterKey());

		const res = await context.addChildInContext(regesterKeyNode, AUTH_SERVICE_INFO_ADMIN_RELATION_NAME, AUTH_SERVICE_RELATION_TYPE_PTR_LST, context);
		setEnvValue("REGISTER_KEY", res.info.value.get());

		return {
			id: res.getId().get(),
			type: res.getType().get(),
			name: res.getName().get(),
			value: res.info.value.get(),
		};
	}

	public generateRegisterKey() {
		if (process.env.REGISTER_KEY) return process.env.REGISTER_KEY;

		const generator = require("generate-password");
		const registerKey = generator.generate({ length: 20, numbers: true });
		return registerKey;
	}

	public async updateRegisterKeyNode(): Promise<IRegisterKeyObject> {
		const child = await this.getRegisterKeySpinalNode();
		if (!child) throw new OperationError("NOT_FOUND", HttpStatusCode.NOT_FOUND);

		child.info.value.set(this.generateRegisterKey());

		return {
			id: child.getId().get(),
			type: child.getType().get(),
			name: child.getName().get(),
			value: child.info.value.get(),
		};
	}

	public async getRegisterKeyNode(): Promise<IRegisterKeyObject> {
		const found = await this.getRegisterKeySpinalNode();
		if (!found) throw new OperationError("NOT_FOUND", HttpStatusCode.NOT_FOUND);

		return {
			id: found.getId().get(),
			type: found.getType().get(),
			name: found.getName().get(),
			value: found.info.value.get(),
		};
	}

	public generateTokenBosAdmin(plateformInfo: any) {
		const secret = TokensService.getInstance().generateTokenKey();

		let token = jwt.sign(
			{
				...plateformInfo,
				platformName: plateformInfo.name,
			},
			secret,
			{ expiresIn: "50y" },
		);
		// let decodedToken = jwt_decode(token);
		return token;
	}

	public async registerNewPlatform(object: IRegisterParams): Promise<IPlatform | string> {
		const plateform = await this.getPlatformByClientId(object.clientId);
		const storedSecret = plateform?.info.clientSecret?.get();
		if (!plateform || !(await this._verifyClientSecret(object.clientSecret, storedSecret))) {
			await LogsService.getInstance().createLog(undefined, PLATFORM_LOG_CATEGORY_NAME, EVENTS_NAMES.REGISTER, EVENTS_REQUEST_NAMES.REGISTER_NOT_VALID, "Invalid ClientId or ClientSecret");
			throw new OperationError("Invalid ClientId or ClientSecret", HttpStatusCode.BAD_REQUEST);
		}
		if (!storedSecret.startsWith("$2")) plateform.info.clientSecret.set(await bcrypt.hash(object.clientSecret, 10));

		const plateformName = plateform.getName().get();
		const tokenBosAdmin = this.generateTokenBosAdmin(plateformName);

		plateform.info.statusPlatform.set(statusPlatform.connected);
		plateform.info.mod_attr("TokenBosAdmin", tokenBosAdmin);
		plateform.info.mod_attr("TokenAdminBos", "");

		await LogsService.getInstance().createLog(plateform, PLATFORM_LOG_CATEGORY_NAME, EVENTS_NAMES.REGISTER, EVENTS_REQUEST_NAMES.REGISTER_VALID, "platform registered", { changedFields: ["statusPlatform", "TokenBosAdmin", "TokenAdminBos"] });
		return this._formatPlatform(plateform);
	}

	public async updateNewPlatform(updateParams: any) {
		const [platform] = await this.getPlatformsNodes(updateParams.platformId);
		if (!platform) throw new OperationError("NOT_FOUND", HttpStatusCode.NOT_FOUND);

		const jsonData = this._validateRegisterUpdateJsonData(updateParams?.jsonData);

		if (platform.info.TokenBosAdmin?.get() === updateParams.TokenBosAdmin) {
			// Update existing organ list.
			const oldOrgans = await platform.getChildren("HasOrgan");
			await updateOrganProfile(oldOrgans, platform, jsonData.organList);
			// Update existing user profiles.
			const oldUserProfileList = await platform.getChildren(AUTH_SERVICE_USER_PROFILE_RELATION_NAME);
			await updateAppUserProfile(oldUserProfileList, platform, jsonData.userProfileList, "userProfile");

			// Update existing app profiles.
			const oldAppProfileList = await platform.getChildren(AUTH_SERVICE_APP_PROFILE_RELATION_NAME);
			await updateAppUserProfile(oldAppProfileList, platform, jsonData.appProfileList, "appProfile");

			platform.info.mod_attr("lastSyncTime", Date.now());
			if (updateParams.TokenAdminBos && !platform.info?.TokenAdminBos?.get())
				// if the token is not already set
				await this.updateTokenAdminBosInGraph(platform, updateParams.TokenAdminBos);

			await LogsService.getInstance().createLog(platform, PLATFORM_LOG_CATEGORY_NAME, EVENTS_NAMES.PUSH_DATA, EVENTS_REQUEST_NAMES.PUSH_DATA, "Push Data Valid ", { changedFields: ["organList", "userProfileList", "appProfileList", "lastSyncTime"] });
			return;
		}

		await LogsService.getInstance().createLog(platform, PLATFORM_LOG_CATEGORY_NAME, EVENTS_NAMES.PUSH_DATA, EVENTS_REQUEST_NAMES.PUSH_DATA_NOT_VALID, "Push Data Not Valid Empty Json Data");
		throw new OperationError("NOT_FOUND", HttpStatusCode.NOT_FOUND);
	}

	private _validateRegisterUpdateJsonData(jsonData: any): { organList: any[]; userProfileList: any[]; appProfileList: any[] } {
		if (!jsonData || typeof jsonData !== "object") {
			throw new OperationError("INVALID_JSON_DATA", HttpStatusCode.BAD_REQUEST);
		}

		const { organList, userProfileList, appProfileList } = jsonData;

		if (!Array.isArray(organList) || !Array.isArray(userProfileList) || !Array.isArray(appProfileList)) {
			throw new OperationError("INVALID_JSON_DATA", HttpStatusCode.BAD_REQUEST);
		}

		return { organList, userProfileList, appProfileList };
	}

	public sendTokenAdminBosUpdatingRequest(platformId: string) {}

	public async sendUpdatePlatformDataRequest(plateformId: string) {
		const [plateform] = await this.getPlatformsNodes(plateformId);
		const token = plateform?.info?.TokenAdminBos?.get();
		const tempUrl = plateform?.info?.updateUrl?.get();

		let url = tempUrl || plateform?.info?.url?.get();

		if (!token || !url) {
			throw new OperationError("NOT_FOUND", HttpStatusCode.NOT_FOUND);
		}

		return axios.put(url, {}, { headers: { Authorization: `Bearer ${token}` } }).then((result) => {
			plateform.info.mod_attr("lastSyncTime", Date.now());
			return plateform.info.get();
		});
	}

	public async getPlatformLoginConfig(url: string, clientUrl: string): Promise<{ cookieName: string; clientUrl: string } | undefined> {
		const platform = await this.getPlateformByApiUrl(url);
		if (!platform) return undefined;

		const token = platform.info.TokenAdminBos?.get();
		return axios
			.get(`${url}/api/v1/get_bos_cookie_name`, {
				headers: { Authorization: `Bearer ${token}` },
				params: { clientUrl },
			})
			.then((result) => {
				const cookieName = result.data?.name;
				const clientUrl = result.data?.clientUrl;
				if (typeof cookieName !== "string" || !/^[A-Za-z0-9_-]+$/.test(cookieName)) return undefined;
				if (typeof clientUrl !== "string") return undefined;

				const parsedClientUrl = new URL(clientUrl);
				if (!["http:", "https:"].includes(parsedClientUrl.protocol)) return undefined;
				return { cookieName, clientUrl: clientUrl.replace(/\/$/, "") };
			})
			.catch(() => undefined);
	}

	public async getPlatformCookieName(url: string): Promise<string | undefined> {
		const platform = await this.getPlateformByApiUrl(url);
		const clientUrl = platform?.info.vueClientUrl?.get();
		if (!clientUrl) return undefined;
		return this.getPlatformLoginConfig(url, clientUrl).then((config) => config?.cookieName);
	}

	public async updateTokenAdminBosInGraph(platform: string | SpinalNode, token: string): Promise<string> {
		if (typeof platform === "string") {
			const [platformNode] = await this.getPlatformsNodes(platform);
			platform = platformNode;
		}
		if (!token) return "";

		platform.info.mod_attr("TokenAdminBos", token.trim());
		return token;
	}

	public async getPlateformLogs(id: string): Promise<IPlatformLogs[]> {
		try {
			const [platform] = await this.getPlatformsNodes(id);
			const logs = await platform.getChildren(AUTH_SERVICE_LOG_RELATION_NAME);
			return Promise.all(logs.map((log) => LogsService.getInstance().formatLog(log)));
		} catch (error) {
			throw new OperationError("NOT_FOUND", HttpStatusCode.NOT_FOUND);
		}
	}

	public async getRegisterKeySpinalNode(): Promise<SpinalNode | undefined> {
		const context = await this.getRegisterKeyContext();
		const childrens = await context.getChildren(AUTH_SERVICE_INFO_ADMIN_RELATION_NAME);
		return childrens.find((child) => child.getName().get() === "registerKey");
	}

	public async getPlatformsNodes(id?: string): Promise<SpinalNode[]> {
		const context = await this.getContext();
		const nodes = await context.getChildren(AUTH_SERVICE_PLATFORM_RELATION_NAME);
		if (!id) return nodes;

		return nodes.filter((platform) => platform.getId().get() === id || platform.info.clientId?.get() === id);
	}

	public async getPlatformByClientId(clientId: string): Promise<SpinalNode | undefined> {
		const nodes = await this.getPlatformsNodes();
		return nodes.find((platform) => platform.info.clientId?.get() === clientId);
	}

	public async getPlatformsByName(name: string): Promise<SpinalNode[]> {
		const nodes = await this.getPlatformsNodes();
		return nodes.filter((platform) => platform.getName()?.get() === name);
	}

	public async addLoginServerToPlatform(platform: SpinalNode, ids: string[] = []): Promise<SpinalNode[]> {
		const nodes = await loginService.getServeralServersById(ids);
		const promises = nodes.map((el) => platform.addChild(el, PLATFORM_TO_LOGIN_SERVER, SPINAL_RELATION_PTR_LST_TYPE));
		return Promise.all(promises);
	}

	public async removeLoginServerFromPlatform(platform: SpinalNode | string, ids: string[] = []): Promise<string[]> {
		const nodes = await loginService.getServeralServersById(ids);
		if (nodes.length === 0) return [];

		if (typeof platform === "string") {
			const [p] = await this.getPlatformsNodes(platform);
			platform = p;
		}
		await platform.removeChildren(nodes, PLATFORM_TO_LOGIN_SERVER, SPINAL_RELATION_PTR_LST_TYPE);
		return ids;
	}

	public async editLoginServerLink(platform: SpinalNode, loginServerIds: string[]) {
		const servers = await this.getLoginServerFromPlatform(platform);
		const idsObj = servers.reduce((obj, el) => {
			const id = el.getId().get();
			obj[id] = el;
			return obj;
		}, {} as Record<string, SpinalNode>);

		const idsToAdd = [];

		for (const id of loginServerIds) {
			if (idsObj[id]) delete idsObj[id];
			else idsToAdd.push(id);
		}

		const toDelete = Array.from(Object.keys(idsObj));

		const promises = [this.addLoginServerToPlatform(platform, idsToAdd), this.removeLoginServerFromPlatform(platform, toDelete)];

		return Promise.all(promises);
	}

	public async getLoginServerFromPlatform(platform: string | SpinalNode): Promise<SpinalNode[]> {
		if (typeof platform === "string") {
			let [platformNode] = await this.getPlatformsNodes(platform);
			platform = platformNode;
		}

		let node = platform;

		if (!node) return [];

		return node.getChildren(PLATFORM_TO_LOGIN_SERVER);
	}

	public _formatPlatform(platform: SpinalNode): IPlatform {
		return {
			id: platform.getId().get(),
			type: platform.getType().get(),
			name: platform.getName().get(),
			statusPlatform: platform.info.statusPlatform?.get(),
			url: platform.info.url?.get(),
			redirectUrl: platform.info.redirectUrl?.get(),
			updateUrl: platform.info.updateUrl?.get(),
			vueClientUrl: platform.info.vueClientUrl?.get(),
			address: platform.info.address?.get(),
			TokenBosAdmin: platform.info.TokenBosAdmin?.get(),
			TokenAdminBos: platform.info.TokenAdminBos?.get(),
			idPlatformOfAdmin: platform.info.idPlatformOfAdmin?.get(),
			clientId: platform.info.clientId?.get(),
			lastSyncTime: platform.info.lastSyncTime?.get(),
			grant_types: platform.info.grant_types?.get() || [],
			// authentication_method: platform.info.authentication_method?.get(),
			// authentication_info: platform.info.authentication_info?.get(),
		};
	}

	private async _verifyClientSecret(candidate: string, stored: string): Promise<boolean> {
		if (!stored || typeof candidate !== "string") return false;
		if (stored.startsWith("$2")) return bcrypt.compare(candidate, stored);
		return candidate === stored; // Compatibility with existing platform records.
	}

	private _verifyAuthInfo(authentication_method: CONNECTION_METHODS, authentication_info: ISAMLAuthenticationInfo | IOAuthAuthenticationInfo | ILocalAuthenticationInfo): Boolean {
		switch (authentication_method) {
			case CONNECTION_METHODS.local:
				return isLocalAuthenticationInfo(authentication_method);

			case CONNECTION_METHODS.oauth2:
				return isOAuthAuthenticationInfo(authentication_info);

			case CONNECTION_METHODS.saml:
				return isSAMLAuthenticationInfo(authentication_info);

			default:
				return false;
		}
	}

	private _formatPlatformCreationParams(platformCreationParms: IPlatformCreateRequest & { clientId: string; clientSecret: string }) {
		let grant_types = platformCreationParms.grant_types;
		if (!Array.isArray(grant_types)) grant_types = [grant_types];
		const { loginServerIds, ...storedParameters } = platformCreationParms;

		return Object.assign({}, storedParameters, {
			clientSecret: platformCreationParms.clientSecret,
			url: platformCreationParms.url,
			redirectUrl: platformCreationParms.redirectUrl,
			address: platformCreationParms.address || "",
			statusPlatform: statusPlatform["not connected"],
			grant_types,
			// ...(platformCreationParms.authentication_method === CONNECTION_METHODS.local && {
			// 	authentication_info: {
			// 		code_challenge: "sdfsdfsdfsdf", // generate code challenge
			// 		code_challenge_method: "S256"
			// 	}
			// })
		});
	}

	private async _assertPlatformUniqueness(platformCreationParms: IPlatformCreateRequest & { clientId: string }): Promise<void> {
		const platforms = await this.getPlatformsNodes();
		const normalizedName = String(platformCreationParms.name || "")
			.trim()
			.toLowerCase();
		const normalizedClientId = String(platformCreationParms.clientId || "").trim();

		if (!normalizedName || !normalizedClientId) {
			throw new OperationError("INVALID_PLATFORM_DATA", HttpStatusCode.BAD_REQUEST);
		}

		const hasSameName = platforms.some(
			(platform) =>
				String(platform.getName()?.get() || "")
					.trim()
					.toLowerCase() === normalizedName,
		);
		if (hasSameName) throw new OperationError("PLATFORM_NAME_ALREADY_USED", HttpStatusCode.BAD_REQUEST);

		const hasSameClientId = platforms.some((platform) => String(platform.info.clientId?.get() || "").trim() === normalizedClientId);
		if (hasSameClientId) throw new OperationError("PLATFORM_CLIENT_ID_ALREADY_USED", HttpStatusCode.BAD_REQUEST);
	}

	private async _assertPlatformUpdateUniqueness(platformId: string, requestBody: IPlatformUpdateParams): Promise<void> {
		if (requestBody.name === undefined) return;
		const platforms = await this.getPlatformsNodes();
		const normalizedName = requestBody.name.toLowerCase();
		const duplicateName = platforms.some(
			(platform) =>
				platform.getId().get() !== platformId &&
				String(platform.getName()?.get() || "")
					.trim()
					.toLowerCase() === normalizedName,
		);
		if (duplicateName) throw new OperationError("PLATFORM_NAME_ALREADY_USED", HttpStatusCode.BAD_REQUEST);
	}

	private async _assertLoginServersExist(ids?: string[]): Promise<void> {
		if (ids === undefined || ids.length === 0) return;
		const servers = await loginService.getServeralServersById(ids);
		if (servers.length !== ids.length) throw new OperationError("LOGIN_SERVER_NOT_FOUND", HttpStatusCode.BAD_REQUEST);
	}
}

async function updateOrganProfile(oldOrgans: SpinalNode<any>[], platform: SpinalNode<any>, newList: any[]) {
	var arrayDelete = [];
	var arrayCreate = [];
	for (const oldOrgan of oldOrgans) {
		const resSome = newList.some((it) => {
			return it.label === oldOrgan.getName().get();
		});
		if (resSome === false) {
			arrayDelete.push(oldOrgan);
		}
	}
	for (const newOrgan of newList) {
		const resSome = oldOrgans.some((it) => {
			return it.getName().get() === newOrgan.label;
		});

		if (resSome === false) {
			arrayCreate.push(newOrgan);
		}
	}
	for (const organ of arrayDelete) {
		await organ.removeFromGraph();
	}
	const organService = OrganService.getInstance();
	for (const organ of arrayCreate) {
		organService.createOrgan({
			name: organ.label,
			organType: organ.type,
			statusOrgan: "online",
			platformId: platform.getId().get(),
		});
	}
}

async function updateAppUserProfile(oldList: SpinalNode<any>[], platform: SpinalNode<any>, newList: any[], type: string) {
	const profileServices = ProfileServices.getInstance();

	var arrayDelete = [];
	var arrayCreate = [];
	if (type === "userProfile") {
		for (const olditem of oldList) {
			const resSome = newList.some((it) => {
				return it.userProfileId === olditem.info.userProfileId.get();
			});
			if (resSome === false) {
				arrayDelete.push(olditem);
			}
		}
		for (const newItem of newList) {
			const resSome = oldList.some((it) => {
				return it.info.userProfileId.get() === newItem.userProfileId;
			});

			if (resSome === false) {
				arrayCreate.push(newItem);
			}
		}
		const codes = arrayDelete.length > 0 ? await SpinalUniqueCodeService.getInstance().getAllCodes() : [];
		for (const item of arrayDelete) {
			await deleteProfileAndUnlinkAssignments(item, codes);
		}

		for (const item of arrayCreate) {
			await profileServices.createUserProfileService({
				userProfileId: item.userProfileId,
				name: item.label,
				platformId: platform.getId().get(),
			});
		}
	} else if (type === "appProfile") {
		for (const olditem of oldList) {
			const resSome = newList.some((it) => {
				return it.appProfileId === olditem.info.appProfileId.get();
			});
			if (resSome === false) {
				arrayDelete.push(olditem);
			}
		}
		for (const newItem of newList) {
			const resSome = oldList.some((it) => {
				return it.info.appProfileId.get() === newItem.appProfileId;
			});

			if (resSome === false) {
				arrayCreate.push(newItem);
			}
		}
		const codes = arrayDelete.length > 0 ? await SpinalUniqueCodeService.getInstance().getAllCodes() : [];
		for (const item of arrayDelete) {
			await deleteProfileAndUnlinkAssignments(item, codes);
		}
		for (const item of arrayCreate) {
			await profileServices.createAppProfileService({
				appProfileId: item.appProfileId,
				name: item.label,
				platformId: platform.getId().get(),
			});
		}
	}
}
