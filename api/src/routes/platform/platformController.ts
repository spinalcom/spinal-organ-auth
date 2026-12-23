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

import { Body, Controller, Delete, Get, Path, Post, Put, Request, Route, Security, SuccessResponse, Tags } from "tsoa";
import type * as express from "express";
import { BosRequestOperation, IBuildingOpeningRequest, IBuildingReadAuthorization, IPlatform, IPlatformCreateRequest, IPlatformCreationResult, IPlatformSecretRotationResult, IPlatformUpdateParams, IReadableBuilding, IRegisterKeyObject, IPlatformLogs } from "./platform.model";
import { IUserProfile } from "./userProfile.model";
import { IAppProfile } from "./appProfile.model";
import { PlatformService } from "./platformServices";
import { BuildingOpeningService } from "./buildingOpeningService";
import { ProfileServices } from "./profileServices";
import { HttpStatusCode } from "../../utilities/http-status-code";
import { SCOPES } from "../../constant";
import loginService from "../loginServer/loginServerService";

/** the platform whose own token signs the request; undefined for a user, an application or an administrator */
function callingPlatformId(request: express.Request): string | undefined {
	const principal = (request as express.Request & { user?: { actor?: string; platformId?: string } }).user;
	return principal?.actor === "platform" ? principal.platformId : undefined;
}

@Tags("Platforms")
@Route("platforms")
export class PlatformsController extends Controller {
	@Security("jwt", [SCOPES.authAdmin, SCOPES.platformsCreate])
	@SuccessResponse("201", "Created") // Custom success response
	@Post()
	public async createPlateform(@Body() requestBody: IPlatformCreateRequest): Promise<IPlatformCreationResult | { error: string }> {
		try {
			let platform = await PlatformService.getInstance().createPlateform(requestBody);
			this.setHeader("Cache-Control", "no-store");
			this.setStatus(HttpStatusCode.CREATED);
			return platform;
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	@Security("jwt", [SCOPES.authAdmin, SCOPES.platformsRead])
	@Get()
	public async getPlatforms(): Promise<IPlatform[] | { error: string }> {
		try {
			const platforms = await PlatformService.getInstance().getPlateforms();
			this.setStatus(HttpStatusCode.OK);
			return platforms;
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	@Security("jwt", [SCOPES.authAdmin, SCOPES.platformsRead])
	@Get("{platformId}")
	public async getPlateform(@Path() platformId: string): Promise<IPlatform | { error: string }> {
		try {
			const platform = await PlatformService.getInstance().getPlateform(platformId);
			this.setStatus(HttpStatusCode.OK);
			return platform;
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	@Security("jwt", [SCOPES.authAdmin, SCOPES.platformsLoginServersRead])
	@Get("{platformId}/loginServers")
	public async getPlateformLoginServers(@Path() platformId: string): Promise<any> {
		try {
			const servers = await PlatformService.getInstance().getLoginServerFromPlatform(platformId);
			this.setStatus(HttpStatusCode.OK);
			return servers.map((el) => loginService.formatServerNode(el));
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	@Security("jwt", [SCOPES.authAdmin, SCOPES.platformsLoginServersUpdate])
	@Post("{platformId}/loginServers")
	public async removeLoginServersFromPlateform(@Path() platformId: string, @Body() data: { ids: string[] }): Promise<any> {
		try {
			const servers = await PlatformService.getInstance().removeLoginServerFromPlatform(platformId, data.ids);
			this.setStatus(HttpStatusCode.OK);
			return servers;
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	@Security("jwt", [SCOPES.authAdmin, SCOPES.platformsDelete])
	@Delete("{platformId}")
	public async deletePlatform(@Path() platformId: string): Promise<{ message?: string; error?: string }> {
		try {
			await PlatformService.getInstance().deletePlatform(platformId);
			this.setStatus(HttpStatusCode.OK);
			return { message: "Platform deleted" };
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	@Security("jwt", [SCOPES.authAdmin, SCOPES.platformsUpdate])
	@Put("{platformId}")
	public async updatePlateform(@Path() platformId: string, @Body() requestBody: IPlatformUpdateParams): Promise<IPlatform | { error: string }> {
		try {
			const updated = await PlatformService.getInstance().updatePlateform(platformId, requestBody);
			this.setStatus(HttpStatusCode.OK);
			return updated;
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	@Security("jwt", [SCOPES.authAdmin, SCOPES.platformsUpdate])
	@Post("{platformId}/rotateSecret")
	public async rotatePlatformSecret(@Path() platformId: string): Promise<IPlatformSecretRotationResult | { error: string }> {
		try {
			const credentials = await PlatformService.getInstance().rotateClientSecret(platformId);
			this.setHeader("Cache-Control", "no-store");
			this.setStatus(HttpStatusCode.OK);
			return credentials;
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	@Security("jwt", [SCOPES.authAdmin, SCOPES.platformsProfilesRead])
	@Get("{platformId}/getUserProfileList")
	public async getUserProfileList(@Path() platformId: string): Promise<IUserProfile[] | { error: string }> {
		try {
			const userProfile = await ProfileServices.getInstance().getUserProfileService(platformId);
			this.setStatus(HttpStatusCode.OK);
			return userProfile;
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	@Security("jwt", [SCOPES.authAdmin, SCOPES.platformsProfilesRead])
	@Get("{platformId}/getAppProfileList")
	public async getAppProfileService(@Path() platformId: string): Promise<IAppProfile[] | { error: string }> {
		try {
			const appProfile = await ProfileServices.getInstance().getAppProfileService(platformId);
			this.setStatus(HttpStatusCode.OK);
			return appProfile;
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	@Security("jwt", [SCOPES.authAdmin, SCOPES.platformsLogsRead])
	@Get("{platformId}/platformLogs")
	public async getPlatformLogs(@Path() platformId: string): Promise<IPlatformLogs[] | { error: string }> {
		try {
			const plateformLogs = await PlatformService.getInstance().getPlateformLogs(platformId);
			this.setStatus(HttpStatusCode.OK);
			return plateformLogs;
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	// The service validates the stored, signed platform credential itself so a
	// recently expired token can be renewed without being rejected by the JWT middleware.
	@Security("all")
	@Post("/updatePlatformToken")
	public async updatePlatformToken(@Body() requestBody: { clientId: string; token: string }): Promise<{ code: number; token?: string; error?: string }> {
		try {
			const token = await PlatformService.getInstance().updatePlatformToken(requestBody);
			this.setStatus(HttpStatusCode.OK);
			return { code: HttpStatusCode.OK, token };
		} catch (error: any) {
			const code = error.status || HttpStatusCode.INTERNAL_SERVER_ERROR;
			this.setStatus(code);

			return { code, error: error.message };
		}
	}

	// Public on purpose: BOS calls it when its platform token is expired or refused (for instance after a
	// password change), so it cannot require a token. The client secret authenticates the call, like an
	// OAuth2 client_credentials grant; failures are logged and limited (429 + Retry-After once locked).
	@Security("all")
	@Post("/renewPlatformToken")
	public async renewPlatformToken(@Request() request: express.Request, @Body() requestBody: { clientId: string; clientSecret: string }): Promise<{ code: number; token?: string; error?: string }> {
		this.setHeader("Cache-Control", "no-store");
		try {
			const token = await PlatformService.getInstance().renewPlatformTokenWithClientSecret(requestBody, request.ip || request.socket?.remoteAddress || "unknown");
			this.setStatus(HttpStatusCode.OK);
			return { code: HttpStatusCode.OK, token };
		} catch (error: any) {
			const code = error.status || HttpStatusCode.INTERNAL_SERVER_ERROR;
			this.setStatus(code);
			if (code === HttpStatusCode.TOO_MANY_REQUESTS) {
				this.setHeader("Retry-After", String(error.retryAfter));
				return { code, error: "TOO_MANY_ATTEMPTS" };
			}
			return { code, error: code === HttpStatusCode.UNAUTHORIZED ? "UNAUTHORIZED" : "PLATFORM_TOKEN_RENEWAL_FAILED" };
		}
	}

	@Security("jwt", [SCOPES.tokensVerify])
	@Post("/verifyBosRequest")
	public async verifyBosRequest(@Request() request: express.Request, @Body() body: { token: string; operation: BosRequestOperation }): Promise<{ valid: boolean }> {
		const principal = (request as express.Request & { user?: { actor?: string; platformId?: string } }).user;
		const valid = principal?.actor === "platform" && typeof principal.platformId === "string" && !!principal.platformId && PlatformService.getInstance().verifyBosRequestToken(body.token, principal.platformId, body.operation);
		this.setHeader("Cache-Control", "no-store");
		this.setStatus(valid ? HttpStatusCode.OK : HttpStatusCode.FORBIDDEN);
		return { valid };
	}

	/** The buildings that the calling platform may read, when its type is PAM. */
	@Security("jwt", [SCOPES.tokensVerify])
	@Get("/buildings/readable")
	public async getReadableBuildings(@Request() request: express.Request): Promise<IReadableBuilding[] | { error: string }> {
		this.setHeader("Cache-Control", "no-store");
		try {
			const buildings = await PlatformService.getInstance().getReadableBuildings(callingPlatformId(request));
			this.setStatus(HttpStatusCode.OK);
			return buildings;
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	/** A one-minute authorization to read the summary of a building from its own API. */
	@Security("jwt", [SCOPES.tokensVerify])
	@Post("/buildings/{buildingId}/authorization")
	public async authorizeBuildingRead(@Request() request: express.Request, @Path() buildingId: string): Promise<IBuildingReadAuthorization | { error: string }> {
		this.setHeader("Cache-Control", "no-store");
		try {
			const authorization = await PlatformService.getInstance().authorizeBuildingRead(callingPlatformId(request), buildingId);
			this.setStatus(HttpStatusCode.OK);
			return authorization;
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	/** Prepares the opening of the portal of a building, for a user signed in to the calling PAM: GET /tokens/redirect/{id} */
	@Security("jwt", [SCOPES.tokensVerify])
	@Post("/buildings/{buildingId}/opening")
	public async createBuildingOpening(@Request() request: express.Request, @Path() buildingId: string, @Body() body: IBuildingOpeningRequest): Promise<{ id: string } | { error: string }> {
		this.setHeader("Cache-Control", "no-store");
		try {
			const id = await BuildingOpeningService.getInstance().create(callingPlatformId(request), buildingId, body);
			this.setStatus(HttpStatusCode.OK);
			return { id };
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	@Security("jwt", [SCOPES.authAdmin, SCOPES.platformsDataUpdate])
	@Post("/updatePlatformData/{platformId}")
	public async sendUpdatePlatformDataRequest(@Path() platformId: string) {
		try {
			const data = await PlatformService.getInstance().sendUpdatePlatformDataRequest(platformId);
			this.setStatus(HttpStatusCode.OK);
			return data;
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}
}
