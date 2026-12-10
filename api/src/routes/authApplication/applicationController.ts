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

import { Body, Controller, Delete, Get, Path, Post, Put, Request, Route, Security, SuccessResponse, Tags } from "tsoa";
import * as express from "express";
import { IApplication, IApplicationCreationParams, IApplicationCreationResult, IApplicationSecretRotationResult, IApplicationUpdateParams, IApplicationLoginParams, IApplicationLogs } from "./application.model";
import { ApplicationService } from "./applicationService";
import { IApplicationToken } from "../tokens/token.model";
import { HttpStatusCode } from "../../utilities/http-status-code";
import { SCOPES } from "../../constant";
import { TokensService } from "../tokens/tokenService";

let applicationService = ApplicationService.getInstance();

@Tags("Applications")
@Route("applications")
export class ApplicationsController extends Controller {
	@Security("jwt", [SCOPES.authAdmin, SCOPES.applicationsCreate])
	@SuccessResponse("201", "Created") // Custom success response
	@Post()
	public async createApplication(@Body() requestBody: IApplicationCreationParams): Promise<IApplicationCreationResult | { error: string }> {
		try {
			let application = await applicationService.createApplication(requestBody);
			this.setHeader("Cache-Control", "no-store");
			this.setStatus(HttpStatusCode.CREATED);
			return application;
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	@Security("jwt", [SCOPES.authAdmin, SCOPES.applicationsRead])
	@Get()
	public async getApplications(): Promise<IApplication[] | { error: string }> {
		try {
			const applications = await applicationService.getApplications();
			this.setStatus(HttpStatusCode.OK);
			return applications;
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	@Security("jwt", [SCOPES.authAdmin, SCOPES.applicationsRead, SCOPES.applicationsSelfRead])
	@Get("{applicationId}")
	public async getApplication(@Path() applicationId: string): Promise<IApplication | { error: string }> {
		try {
			const application = await applicationService.getApplication(applicationId);
			this.setStatus(HttpStatusCode.OK);
			return application;
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	@Security("jwt", [SCOPES.authAdmin, SCOPES.applicationsDelete])
	@Delete("{applicationId}")
	public async deleteApplication(@Path() applicationId: string): Promise<{ message?: string; error?: string }> {
		try {
			await applicationService.deleteApplication(applicationId);
			this.setStatus(HttpStatusCode.OK);
			return { message: "Application deleted" };
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	@Security("jwt", [SCOPES.authAdmin, SCOPES.applicationsUpdate])
	@Put("{applicationId}")
	public async updateApplication(@Path() applicationId: string, @Body() requestBody: IApplicationUpdateParams): Promise<IApplication | { error: string }> {
		try {
			const updated = await applicationService.updateApplication(applicationId, requestBody);

			this.setStatus(HttpStatusCode.OK);
			return updated;
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	@Security("jwt", [SCOPES.authAdmin, SCOPES.applicationsUpdate])
	@Post("{applicationId}/rotateSecret")
	public async rotateApplicationSecret(@Path() applicationId: string): Promise<IApplicationSecretRotationResult | { error: string }> {
		try {
			const credentials = await applicationService.rotateClientSecret(applicationId);
			this.setHeader("Cache-Control", "no-store");
			this.setStatus(HttpStatusCode.OK);
			return credentials;
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	@Security("all")
	@Post("/login")
	public async login(@Body() requestBody: IApplicationLoginParams, @Request() request: express.Request): Promise<IApplicationToken | { error: string }> {
		try {
			const platformHeader = request.headers["x-access-token"];
			const platformToken = Array.isArray(platformHeader) ? platformHeader[0] : platformHeader;
			let platformId: string | undefined;

			if (platformToken) {
				const platform = await TokensService.getInstance().checkIfItsPlatformToken(platformToken);
				platformId = platform.getId().get();
			}

			const appToken = await applicationService.login(requestBody, platformId);
			this.setStatus(HttpStatusCode.OK);
			return appToken;
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	@Security("jwt", [SCOPES.authAdmin, SCOPES.applicationsLogsRead])
	@Get("{applicationId}/applicationLogs")
	public async getApplicationLogs(@Path() applicationId: string): Promise<IApplicationLogs[] | { error: string }> {
		try {
			const application = await applicationService.getApplicationLogs(applicationId);
			this.setStatus(HttpStatusCode.OK);
			return application;
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}
}
