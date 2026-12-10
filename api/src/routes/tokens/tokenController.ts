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

import { Body, Controller, Get, Post, Request, Route, Security, Tags } from "tsoa";
import * as express from "express";
import { IToken, IUserToken, IApplicationToken } from "./token.model";
import { TokensService } from "./tokenService";
import { HttpStatusCode } from "../../utilities/http-status-code";
import { createRedirectToBosUrl } from "../../utilities/redirectToBos";
import { SCOPES } from "../../constant";
import { clearAuthCookie } from "../../security/authCookie";
import { getToken } from "../../security";
import { UserService } from "../authUser/userService";

type ITokenProfileRequest = {
	token: string;
	platformId: string;
};

type IVerifyTokenRequest = {
	tokenParam: string;
	platformId?: string;
	actor?: "user" | "application" | "app" | "code";
};

type IRevokeTokenRequest = {
	token: string;
};

@Tags("Tokens")
@Route("tokens")
export class TokensController extends Controller {
	@Security("jwt", [SCOPES.authAdmin, SCOPES.sessionRead])
	@Get("/verifySession")
	public async verifySession(@Request() request: express.Request): Promise<{ authenticated: boolean; userName?: string }> {
		const userId = (request as express.Request & { user?: { userId?: string } }).user?.userId;
		const user = userId ? await UserService.getInstance().getUser(userId) : undefined;
		this.setStatus(HttpStatusCode.OK);
		return { authenticated: true, ...(user?.userName ? { userName: user.userName } : {}) };
	}

	@Security("jwt", [SCOPES.authAdmin, SCOPES.sessionLogout])
	@Post("/logout")
	public async logout(@Request() request: express.Request): Promise<{ message: string }> {
		try {
			const token = getToken(request);
			if (token) await TokensService.getInstance().removeToken(token);
		} finally {
			clearAuthCookie(request.res);
		}
		this.setStatus(HttpStatusCode.OK);
		return { message: "Logged out" };
	}

	@Security("jwt", [SCOPES.authAdmin, SCOPES.tokensRead])
	@Get("")
	public async getTokens(): Promise<IToken[] | { error: string }> {
		try {
			const tokens = await TokensService.getInstance().getTokens();
			this.setStatus(HttpStatusCode.OK);
			return tokens;
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	@Security("jwt", [SCOPES.authAdmin, SCOPES.tokensUsersRead])
	@Get("/UserToken")
	public async getUserTokens(): Promise<IToken[] | { error: string }> {
		try {
			const userTokens = await TokensService.getInstance().getUserTokens();
			this.setStatus(HttpStatusCode.OK);
			return userTokens;
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	@Security("jwt", [SCOPES.authAdmin, SCOPES.tokensApplicationsRead])
	@Get("/ApplicationToken")
	public async getApplicationTokens(): Promise<IToken[] | { error: string }> {
		try {
			const applicationTokens = await TokensService.getInstance().getApplicationTokens();
			this.setStatus(HttpStatusCode.OK);
			return applicationTokens;
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	@Security("jwt", [SCOPES.authAdmin, SCOPES.tokensProfilesRead, SCOPES.selfRead])
	@Post("/getUserProfileByToken")
	public async getUserProfileByToken(@Body() requestBody: ITokenProfileRequest): Promise<any> {
		try {
			const profile = await TokensService.getInstance().getUserProfileByToken(requestBody.token, requestBody.platformId);
			this.setStatus(HttpStatusCode.OK);
			return profile;
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	@Security("jwt", [SCOPES.authAdmin, SCOPES.tokensProfilesRead])
	@Post("/getAppProfileByToken")
	public async getAppProfileByToken(@Body() requestBody: ITokenProfileRequest): Promise<any> {
		try {
			const profile = await TokensService.getInstance().getAppProfileByToken(requestBody.token, requestBody.platformId);
			this.setStatus(HttpStatusCode.OK);
			return profile;
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	@Security("jwt", [SCOPES.authAdmin, SCOPES.tokensProfilesRead])
	@Post("/getCodeProfileByToken")
	public async getCodeProfileByToken(@Body() requestBody: ITokenProfileRequest): Promise<any> {
		try {
			const profile = await TokensService.getInstance().getCodeProfileByToken(requestBody.token, requestBody.platformId);
			this.setStatus(HttpStatusCode.OK);
			return profile;
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	@Security("jwt", [SCOPES.authAdmin, SCOPES.tokensVerify, SCOPES.selfRead, SCOPES.selfPasswordUpdate, SCOPES.applicationsSelfRead])
	@Post("/verifyToken")
	public async verifyToken(@Body() requestBody: IVerifyTokenRequest): Promise<any> {
		try {
			const verifiedToken = await TokensService.getInstance().verifyToken(requestBody.tokenParam, requestBody.platformId, requestBody.actor);
			this.setStatus(HttpStatusCode.OK);
			return verifiedToken;
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	@Security("jwt", [SCOPES.authAdmin, SCOPES.tokensRedirectCreate])
	@Post("/generate_redirect_url")
	public async createRedirectToBosUrl(@Body() requestBody: { bosurl: string; bosApiUrl: string; token: string }): Promise<{ sessionId: string } | { error: string }> {
		try {
			const sessionId = await createRedirectToBosUrl(requestBody);
			if (sessionId === null) throw new Error("Failed to create redirect URL");

			this.setStatus(HttpStatusCode.OK);
			return { sessionId };
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	@Security("jwt", [SCOPES.authAdmin, SCOPES.tokensRevoke, SCOPES.sessionLogout])
	@Post("/revokeToken")
	public async revokeToken(@Body() requestBody: IRevokeTokenRequest): Promise<{ message?: string; error?: string }> {
		try {
			await TokensService.getInstance().removeToken(requestBody.token);
			this.setStatus(HttpStatusCode.OK);
			return { message: "Token revoked" };
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}
}
