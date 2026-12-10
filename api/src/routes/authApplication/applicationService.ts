/*
 * Copyright 2022 SpinalCom - www.spinalcom.com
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

import { APPLICATION_LIST, AUTH_SERVICE_APPLICATION_RELATION_NAME, APPLICATION_TYPE, AUTH_SERVICE_RELATION_TYPE_PTR_LST, PLATFORM_TYPE, AUTH_SERVICE_APP_PROFILE_RELATION_NAME, AUTH_SERVICE_LOG_RELATION_NAME, APPLICATION_LOG_CATEGORY_NAME, EVENTS_NAMES, EVENTS_REQUEST_NAMES } from "../../constant";

import { SpinalContext, SpinalNode } from "spinal-env-viewer-graph-service";

import { OperationError } from "../../utilities/operation-error";
import { HttpStatusCode } from "../../utilities/http-status-code";
import { IApplication, IApplicationCreationParams, IApplicationCreationResult, IApplicationSecretRotationResult, IApplicationUpdateParams, IApplicationLoginParams, IApplicationLogs } from "./application.model";
import { IApplicationToken } from "../tokens/token.model";
import SpinalMiddleware from "../../spinalMiddleware";
import { LogsService } from "../logs/logService";
import { PlatformService } from "../platform/platformServices";
import { TokensService } from "../tokens/tokenService";
import { updateProfileRelations } from "../platform/profileRelations";
import { generateClientId, generateClientSecret } from "../../security/generatedCredentials";
import { requirePlatformProfile } from "../../security/platformProfileAccess";
import { getApplicationScopes } from "../../scopes";
const bcrypt = require("bcrypt");

export class ApplicationService {
	public context: SpinalContext;
	static instance: ApplicationService;

	private constructor() {}

	static getInstance(): ApplicationService {
		if (!this.instance) this.instance = new ApplicationService();
		return this.instance;
	}

	public async getProfile(platformId: string, profileIdBosConfig: string) {
		return PlatformService.getInstance().getAppProfile(platformId, profileIdBosConfig);
	}

	public async getApplicationListContext() {
		const graph = await SpinalMiddleware.getInstance().getGraph();
		return graph.getContext(APPLICATION_LIST);
	}

	public async createApplicationListContext() {
		const graph = await SpinalMiddleware.getInstance().getGraph();
		const context = new SpinalContext(APPLICATION_LIST);
		return graph.addContext(context);
	}

	public async createApplication(applicationCreationParams: IApplicationCreationParams): Promise<IApplicationCreationResult> {
		this._assertApplicationPayload(applicationCreationParams);
		const clientId = generateClientId();
		const clientSecret = generateClientSecret();
		await this._assertApplicationClientIdUniqueness(clientId);

		const context = await this.getApplicationListContext();

		const applicationObject = {
			clientId,
			clientSecret: await bcrypt.hash(clientSecret, 10),
			redirectUri: applicationCreationParams.redirectUri || "",
			grant_types: applicationCreationParams.grant_types || [],
			scope: getApplicationScopes(),
		};

		const application = new SpinalNode(applicationCreationParams.name, APPLICATION_TYPE);
		application.info.add_attr(applicationObject);

		const res = await context.addChildInContext(application, AUTH_SERVICE_APPLICATION_RELATION_NAME, AUTH_SERVICE_RELATION_TYPE_PTR_LST, context);

		const created = await this._addAppProfileToApplication(res, applicationCreationParams.platformList, Object.keys(applicationCreationParams));
		return { ...created, clientSecret };
	}

	public async login(applicationLoginParams: IApplicationLoginParams, platformId?: string): Promise<IApplicationToken> {
		const app = await this.findApplicationByClientId(applicationLoginParams.clientId);
		const storedSecret = app?.info?.clientSecret?.get();

		if (!app || !(await this._verifyClientSecret(applicationLoginParams.clientSecret, storedSecret))) {
			await LogsService.getInstance().createLog(undefined, APPLICATION_LOG_CATEGORY_NAME, EVENTS_NAMES.CONNECTION, EVENTS_REQUEST_NAMES.LOGIN_NOT_VALID, "Login Not Valid Unknown Client Id && Client Secret ");
			throw new OperationError("NOT_FOUND", HttpStatusCode.NOT_FOUND);
		}
		if (!storedSecret.startsWith("$2")) app.info.clientSecret.set(await bcrypt.hash(applicationLoginParams.clientSecret, 10));

		const platforms = await this._getApplicationPlatforms(app);
		const platformList = requirePlatformProfile(this._formatPlatForms(platforms), platformId);
		const tokenNode = await TokensService.getInstance().createToken(app, { applicationId: app.getId().get(), applicationName: app.getName().get() }, platformList, "application", getApplicationScopes());

		await LogsService.getInstance().createLog(app, APPLICATION_LOG_CATEGORY_NAME, EVENTS_NAMES.CONNECTION, EVENTS_REQUEST_NAMES.LOGIN_VALID, EVENTS_REQUEST_NAMES.LOGIN_VALID);
		return {
			name: tokenNode.getName().get(),
			type: tokenNode.getType().get(),
			token: tokenNode.info.token?.get(),
			createdToken: tokenNode.info.createdToken?.get(),
			expieredToken: tokenNode.info.expieredToken?.get(),
			applicationId: app.getId().get(),
			platformList: platformList,
		};
	}

	private async findApplicationByClientId(client_id: string) {
		const applications = await this.getApplicationNodes();
		const app = applications.find((app) => client_id === app.info.clientId?.get());
		return app;
	}

	public async _getAppPlatformsByClientId(app: string | SpinalNode) {
		const application = typeof app === "string" ? await this.findApplicationByClientId(app) : app;
		const platforms = await this._getApplicationPlatforms(application);
		return this._formatPlatForms(platforms);
	}

	public async getApplications() {
		const applications = await this.getApplicationNodes();

		const promises = applications.map(async (app) => {
			const platforms = await this._getApplicationPlatforms(app);
			return this._formatApplication(app, platforms);
		});

		return Promise.all(promises);
	}

	public async getApplication(id: string): Promise<IApplication> {
		const [app] = await this.getApplicationNodes(id);

		if (!app) throw new OperationError("NOT_FOUND", HttpStatusCode.NOT_FOUND);

		const platformList = await this._getApplicationPlatforms(app);
		return this._formatApplication(app, platformList);
	}

	public async updateApplication(applicationId: string, requestBody: IApplicationUpdateParams): Promise<IApplication> {
		const [app] = await this.getApplicationNodes(applicationId);
		if (!app) {
			await LogsService.getInstance().createLog(app, APPLICATION_LOG_CATEGORY_NAME, EVENTS_NAMES.EDIT, EVENTS_REQUEST_NAMES.EDIT_NOT_VALID, EVENTS_REQUEST_NAMES.EDIT_NOT_VALID);
			throw new OperationError("NOT_FOUND", HttpStatusCode.NOT_FOUND);
		}

		this._assertApplicationPayload(requestBody, true);
		const changedFields = Object.keys(requestBody);
		const keys = ["name", "appType", "redirectUri", "grant_types"];

		for (const key of keys) {
			if (requestBody[key] !== undefined && app.info[key] !== undefined) {
				app.info[key].set(requestBody[key]);
			}
		}

		const oldAppProfileList = await app.getChildren(AUTH_SERVICE_APP_PROFILE_RELATION_NAME);
		const newAppPlatformList = requestBody.platformList || [];
		const graph = await SpinalMiddleware.getInstance().getGraph();
		await updateProfileRelations(graph, app, oldAppProfileList, newAppPlatformList, AUTH_SERVICE_APP_PROFILE_RELATION_NAME, (platform) => platform.appProfile.appProfileAdminId);

		const platformList = await this._getApplicationPlatforms(app);

		await LogsService.getInstance().createLog(app, APPLICATION_LOG_CATEGORY_NAME, EVENTS_NAMES.EDIT, EVENTS_REQUEST_NAMES.EDIT_VALID, EVENTS_REQUEST_NAMES.EDIT_VALID, { changedFields });
		return this._formatApplication(app, platformList);
	}

	public async rotateClientSecret(applicationId: string): Promise<IApplicationSecretRotationResult> {
		const [app] = await this.getApplicationNodes(applicationId);
		if (!app) throw new OperationError("NOT_FOUND", HttpStatusCode.NOT_FOUND);

		const clientSecret = generateClientSecret();
		app.info.clientSecret.set(await bcrypt.hash(clientSecret, 10));
		await TokensService.getInstance().revokeApplicationTokens(app.getId().get());
		await LogsService.getInstance().createLog(app, APPLICATION_LOG_CATEGORY_NAME, EVENTS_NAMES.EDIT, EVENTS_REQUEST_NAMES.EDIT_VALID, "client secret rotated", { changedFields: ["clientSecret"] });
		return { clientId: app.info.clientId.get(), clientSecret };
	}

	public async deleteApplication(applicationId: string): Promise<void> {
		const [appFound] = await this.getApplicationNodes(applicationId);

		if (appFound) {
			await LogsService.getInstance().createLog(appFound, APPLICATION_LOG_CATEGORY_NAME, EVENTS_NAMES.DELETE, EVENTS_REQUEST_NAMES.DELETE_VALID, EVENTS_REQUEST_NAMES.DELETE_VALID);
			await appFound.removeFromGraph();
		} else {
			await LogsService.getInstance().createLog(appFound, APPLICATION_LOG_CATEGORY_NAME, EVENTS_NAMES.DELETE, EVENTS_REQUEST_NAMES.DELETE_NOT_VALID, "Delete Not Valid, User Not Found");
			throw new OperationError("NOT_FOUND", HttpStatusCode.NOT_FOUND);
		}
	}

	public async getInfoToken(tokenParam: string) {
		return TokensService.getInstance().getTokenInfo(tokenParam);
	}

	public async getApplicationLogs(id: string): Promise<IApplicationLogs[]> {
		const context = await this.getApplicationListContext();
		const platforms = await context.getChildren(AUTH_SERVICE_APPLICATION_RELATION_NAME);

		const platform = platforms.find((platform) => platform.getId().get() === id);
		if (!platform) throw new OperationError("NOT_FOUND", HttpStatusCode.NOT_FOUND);

		const logs = await platform.getChildren(AUTH_SERVICE_LOG_RELATION_NAME);
		return Promise.all(logs.map((log) => LogsService.getInstance().formatLog(log)));
	}

	public async getApplicationNodes(id?: string): Promise<SpinalNode[]> {
		const context = await this.getApplicationListContext();
		const applications = await context.getChildren(AUTH_SERVICE_APPLICATION_RELATION_NAME);

		if (!id) return applications;
		return applications.filter((app) => app.getId().get() === id);
	}

	///////////////////////////////////////// PRIVATE FUNCTIONS /////////////////////////////////////////

	private async _getApplicationPlatforms(application: SpinalNode): Promise<{ platform: SpinalNode; profile: SpinalNode }[]> {
		const profiles = await this._getApplicationAppProfile(application);
		const promises = profiles.map(async (profile) => ({
			profile,
			platform: await this._getPlatFormByProfile(profile),
		}));

		return Promise.all(promises);
	}

	private _addAppProfileToApplication(application: SpinalNode, platformList: any[] = [], changedFields: string[] = []) {
		const promises = platformList.map(async (platform) => {
			const pro = await this.getProfile(platform.platformId, platform.appProfile.appProfileId);
			return application.addChild(pro, AUTH_SERVICE_APP_PROFILE_RELATION_NAME, AUTH_SERVICE_RELATION_TYPE_PTR_LST);
		});

		return Promise.all(promises)
			.then(async () => {
				await LogsService.getInstance().createLog(application, APPLICATION_LOG_CATEGORY_NAME, EVENTS_NAMES.CREATE, EVENTS_REQUEST_NAMES.CREATE_VALID, EVENTS_REQUEST_NAMES.CREATE_VALID, { changedFields });
				return this._formatApplication(application);
			})
			.catch(async (err) => {
				await LogsService.getInstance().createLog(application, APPLICATION_LOG_CATEGORY_NAME, EVENTS_NAMES.CREATE, EVENTS_REQUEST_NAMES.CREATE_NOT_VALID, EVENTS_REQUEST_NAMES.CREATE_NOT_VALID, { changedFields });
				throw new OperationError("NOT_CREATED", HttpStatusCode.BAD_REQUEST);
			});
	}

	private _getApplicationAppProfile(application: SpinalNode): Promise<SpinalNode[]> {
		return application.getChildren(AUTH_SERVICE_APP_PROFILE_RELATION_NAME);
	}

	private async _getPlatFormByProfile(profileNode: SpinalNode): Promise<SpinalNode> {
		const parents = await profileNode.getParents(AUTH_SERVICE_APP_PROFILE_RELATION_NAME);
		for (const parent of parents) {
			if (parent.getType().get() === PLATFORM_TYPE) {
				return parent;
			}
		}
	}

	private _formatApplication(application: SpinalNode, platformList?: { platform: SpinalNode; profile: SpinalNode }[]) {
		return {
			id: application.getId().get(),
			type: application.getType().get(),
			name: application.getName().get(),
			appType: application.info.appType?.get() || "",
			redirectUri: application.info.redirectUri?.get() || "",
			grant_types: application.info.grant_types?.get() || [],
			clientId: application.info.clientId.get(),
			...(platformList && { platformList: this._formatPlatForms(platformList) as any }),
		};
	}

	private _formatPlatForms(platformList: { platform: SpinalNode; profile: SpinalNode }[]) {
		return platformList.map(({ platform, profile }) => ({
			platformId: platform.getId().get(),
			platformName: platform.getName().get(),
			idPlatformOfAdmin: platform.info.idPlatformOfAdmin?.get(),
			appProfile: {
				appProfileAdminId: profile.getId().get(),
				appProfileBosConfigId: profile.info.appProfileId.get(),
				appProfileName: profile.getName().get(),
			},
		}));
	}

	private _assertApplicationPayload(payload: IApplicationCreationParams | IApplicationUpdateParams, isUpdate: boolean = false): void {
		const allowedFields = new Set(["name", "appType", "redirectUri", "grant_types", "platformList"]);
		const unknownField = Object.keys(payload).find((key) => !allowedFields.has(key));
		if (unknownField) throw new OperationError(`UNKNOWN_APPLICATION_FIELD:${unknownField}`, HttpStatusCode.BAD_REQUEST);

		if (!isUpdate || payload.name !== undefined) {
			if (typeof payload.name !== "string" || payload.name.trim().length === 0) {
				throw new OperationError("INVALID_APPLICATION_NAME", HttpStatusCode.BAD_REQUEST);
			}
		}

		if (payload.redirectUri !== undefined && payload.redirectUri !== "") {
			try {
				new URL(payload.redirectUri);
			} catch (error) {
				throw new OperationError("INVALID_REDIRECT_URI", HttpStatusCode.BAD_REQUEST);
			}
		}

		if (payload.grant_types !== undefined) {
			if (!Array.isArray(payload.grant_types)) {
				throw new OperationError("INVALID_GRANT_TYPES", HttpStatusCode.BAD_REQUEST);
			}

			const isValid = payload.grant_types.every((grant) => typeof grant === "string" && grant.trim().length > 0);
			if (!isValid) throw new OperationError("INVALID_GRANT_TYPES", HttpStatusCode.BAD_REQUEST);
		}
	}

	private async _verifyClientSecret(candidate: string, stored: string): Promise<boolean> {
		if (!stored || typeof candidate !== "string") return false;
		if (stored.startsWith("$2")) return bcrypt.compare(candidate, stored);
		return candidate === stored; // Compatibility with credentials created before hashes were introduced.
	}

	private async _assertApplicationClientIdUniqueness(clientId: string, currentAppId?: string): Promise<void> {
		const applications = await this.getApplicationNodes();
		const normalizedClientId = clientId.trim();
		const duplicate = applications.find((application) => {
			if (currentAppId && application.getId().get() === currentAppId) return false;
			return String(application.info.clientId?.get() || "").trim() === normalizedClientId;
		});

		if (duplicate) throw new OperationError("CLIENT_ID_ALREADY_USED", HttpStatusCode.BAD_REQUEST);
	}
}
