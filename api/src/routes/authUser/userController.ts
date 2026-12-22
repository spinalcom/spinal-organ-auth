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
import * as express from "express";
import { IUser, IUserCreationParams, IUserCreationResult, IUserPasswordResetResult, IUserUpdateParams, IUserLoginParams, IAuthAdminLoginParams, IAuthAdminUpdateParams, IUserLogs, IUpdateUserPassword } from "./user.model";
import { UserService } from "./userService";
import { IUserSession, IUserToken } from "../tokens/token.model";
import { TokensService } from "../tokens/tokenService";
import { HttpStatusCode } from "../../utilities/http-status-code";
import { SCOPES } from "../../constant";
import { setAuthCookie } from "../../security/authCookie";
import { createBrowserBinding, isBrowserBindingHash } from "../../security/browserBinding";

@Tags("Users")
@Route("users")
export class UsersController extends Controller {
	@Security("jwt", [SCOPES.authAdmin, SCOPES.usersCreate])
	@SuccessResponse("201", "Created") // Custom success response
	@Post()
	public async createUser(@Body() requestBody: IUserCreationParams): Promise<IUserCreationResult | { error: string }> {
		try {
			let user = await UserService.getInstance().createUser(requestBody);
			this.setHeader("Cache-Control", "no-store");
			this.setStatus(HttpStatusCode.CREATED);
			return user;
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	@Security("jwt", [SCOPES.authAdmin, SCOPES.usersRead])
	@Get()
	public async getUsers(): Promise<IUser[] | { error: string }> {
		try {
			const users = await UserService.getInstance().getUsers();
			this.setStatus(HttpStatusCode.OK);
			return users;
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	@Security("jwt", [SCOPES.authAdmin, SCOPES.usersRead, SCOPES.selfRead])
	@Get("{userId}")
	public async getUser(@Path() userId: string): Promise<IUser | { error: string }> {
		try {
			const user = await UserService.getInstance().getUser(userId);
			this.setStatus(HttpStatusCode.OK);
			return user;
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	@Security("jwt", [SCOPES.authAdmin, SCOPES.selfRead])
	@Post("userInfo")
	public async getUserInfoByToken(@Body() body: { token: string }): Promise<IUser | { error: string }> {
		try {
			const user = await UserService.getInstance().getUserInfoByToken(body.token);
			this.setStatus(HttpStatusCode.OK);
			return user;
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	@Security("jwt", [SCOPES.authAdmin, SCOPES.usersDelete])
	@Delete("{userId}")
	public async deleteUser(@Path() userId: string): Promise<void | { error?: string; message?: string }> {
		try {
			await UserService.getInstance().deleteUser(userId);
			this.setStatus(HttpStatusCode.OK);
			return { message: "User deleted" };
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	@Security("jwt", [SCOPES.authAdmin, SCOPES.usersUpdate])
	@Put("{userId}")
	public async updateUser(@Path() userId: string, @Body() requestBody: IUserUpdateParams): Promise<IUser | { error: string }> {
		try {
			const userUpdated = await UserService.getInstance().updateUser(userId, requestBody);
			this.setStatus(HttpStatusCode.OK);
			return userUpdated;
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	@Security("jwt", [SCOPES.authAdmin, SCOPES.usersPasswordUpdate, SCOPES.selfPasswordUpdate])
	@Put("{userName}/updatePassword")
	public async updateUserPassword(@Path() userName: string, @Body() requestBody: IUpdateUserPassword, @Request() request: express.Request): Promise<any | { error: string }> {
		try {
			const userUpdated = await UserService.getInstance().updateUserPassword(userName, requestBody, requestHasScope(request, SCOPES.authAdmin));
			this.setStatus(HttpStatusCode.OK);
			return userUpdated;
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	@Security("jwt", [SCOPES.authAdmin, SCOPES.usersUpdate])
	@Put("{userId}/block")
	public async blockUser(@Path() userId: string, @Request() request: express.Request): Promise<IUser | { error: string }> {
		return this._setUserBlocked(userId, true, request);
	}

	@Security("jwt", [SCOPES.authAdmin, SCOPES.usersUpdate])
	@Put("{userId}/unblock")
	public async unblockUser(@Path() userId: string, @Request() request: express.Request): Promise<IUser | { error: string }> {
		return this._setUserBlocked(userId, false, request);
	}

	private async _setUserBlocked(userId: string, blocked: boolean, request: express.Request): Promise<IUser | { error: string }> {
		try {
			const actorUserId = (request as express.Request & { user?: { userId?: string } }).user?.userId;
			const user = await UserService.getInstance().setUserBlocked(userId, blocked, actorUserId);
			this.setStatus(HttpStatusCode.OK);
			return user;
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	@Security("jwt", [SCOPES.authAdmin, SCOPES.usersPasswordUpdate])
	@Post("{userId}/resetPassword")
	public async resetUserPassword(@Path() userId: string): Promise<IUserPasswordResetResult | { error: string }> {
		try {
			const result = await UserService.getInstance().resetUserPassword(userId);
			this.setHeader("Cache-Control", "no-store");
			this.setStatus(HttpStatusCode.OK);
			return result;
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	@Security("jwt", [SCOPES.authAdmin])
	@Put()
	public async updateAuthAdmin(@Body() requestBody: IAuthAdminUpdateParams): Promise<IUser | { error: string }> {
		try {
			const adminUpdated = await UserService.getInstance().updateAuthAdmin(requestBody);
			this.setStatus(HttpStatusCode.OK);
			return adminUpdated;
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	@Security("jwt", [SCOPES.authAdmin, SCOPES.usersAdminRead])
	@Post("/getAuthAdmin")
	public async getAuthAdmin(): Promise<IUser | { error: string }> {
		try {
			const authAdmin = await UserService.getInstance().getAuthAdmin();
			this.setStatus(HttpStatusCode.OK);
			return authAdmin;
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	@Security("jwt", [SCOPES.authAdmin, SCOPES.usersProfilesRead])
	@Post("/userProfilesList")
	public async userProfilesList(): Promise<any[] | { error: string }> {
		try {
			const profileList = await UserService.getInstance().userProfilesList();
			this.setStatus(HttpStatusCode.OK);
			return profileList;
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	@Security("all")
	@Post("/login")
	public async login(@Body() requestBody: IUserLoginParams, @Request() request: express.Request): Promise<IUserToken | IUserSession | { error: string }> {
		try {
			const platformHeader = request.headers["x-access-token"];
			const platformToken = Array.isArray(platformHeader) ? platformHeader[0] : platformHeader;
			let platformId: string | undefined;

			if (platformToken) {
				const platform = await TokensService.getInstance().checkIfItsPlatformToken(platformToken);
				platformId = platform.getId().get();
			}

			if (requestBody.browserBinding !== undefined && (!platformToken || !isBrowserBindingHash(requestBody.browserBinding))) {
				throw { status: HttpStatusCode.BAD_REQUEST, message: "INVALID_BROWSER_BINDING" };
			}
			if (platformToken) {
				// a platform opening a browser session gives the binding of that browser
				const userToken = await UserService.getInstance().login(requestBody, platformId, requestBody.browserBinding);
				this.setStatus(HttpStatusCode.OK);
				return userToken;
			}

			const binding = createBrowserBinding();
			const userToken = await UserService.getInstance().login(requestBody, platformId, binding.hash);
			setAuthCookie(request.res as any, userToken.token, userToken.expieredToken, undefined, binding.secret);
			this.setStatus(HttpStatusCode.OK);
			return this._formatSession(userToken);
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	@Security("all")
	@Post("/loginAuthAdmin")
	public async loginAuthAdmin(@Body() requestBody: IAuthAdminLoginParams, @Request() request: express.Request): Promise<IUserSession | { error: string }> {
		try {
			const binding = createBrowserBinding();
			const userToken = await UserService.getInstance().loginAuthAdmin(requestBody, binding.hash);
			setAuthCookie(request.res as any, userToken.token, userToken.expieredToken, undefined, binding.secret);
			this.setStatus(HttpStatusCode.OK);
			return this._formatSession(userToken);
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	@Security("jwt", [SCOPES.authAdmin, SCOPES.rolesRead])
	@Post("/getRoles")
	public async getRoles(): Promise<{ name: string }[] | { error: string }> {
		try {
			const roles = await UserService.getInstance().getRoles();
			this.setStatus(HttpStatusCode.OK);
			return roles;
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}
	@Security("jwt", [SCOPES.authAdmin, SCOPES.usersLogsRead])
	@Get("{userId}/userLogs")
	public async getUserLogs(@Path() userId: string): Promise<IUserLogs[] | { error: string }> {
		try {
			const logs = await UserService.getInstance().getUserLogs(userId);
			this.setStatus(HttpStatusCode.OK);
			return logs;
		} catch (error: any) {
			this.setStatus(error.status || HttpStatusCode.INTERNAL_SERVER_ERROR);
			return { error: error.message };
		}
	}

	private _formatSession(userToken: IUserToken): IUserSession {
		const { token, ...session } = userToken;
		return session;
	}
}

function requestHasScope(request: express.Request, requiredScope: SCOPES): boolean {
	const principal = (request as express.Request & { user?: { scope?: string | string[]; scopes?: string | string[]; user?: { scope?: string | string[]; scopes?: string | string[] } } }).user;
	const scope = principal?.scope ?? principal?.scopes ?? principal?.user?.scope ?? principal?.user?.scopes;
	if (Array.isArray(scope)) return scope.includes(requiredScope);
	if (typeof scope === "string") return scope.split(" ").includes(requiredScope);
	return false;
}
