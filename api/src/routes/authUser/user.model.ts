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

import { ILog } from "../logs/log.model";

export interface IPlatformList {
	platformId: string;
	platformName?: string;
	userProfile: {
		name?: string;
		userProfileId?: string;
		userProfileAdminId?: string;
		userProfileBosConfigId?: string;
		userProfileName?: string;
	};
}

/**
 * @export
 * @interface User
 */
export interface IUser {
	id: string | number;
	type?: string;
	name?: string; //nom du noeud du graph
	userName?: string;
	email?: string;
	telephone?: string;
	info?: string; // champs libre optionnel
	mustChangePassword?: boolean;
	/** a blocked user can no longer sign in anywhere, until unblocked */
	blocked?: boolean;
	userType: IUserType;
	grant_types?: string[];
	platformList?: IPlatformList[];
}

export enum IUserType {
	"authAdmin" = "authAdmin",
	"Super User" = "Super User",
	"Simple User" = "Simple User",
}

export interface IUserCreationParams {
	userName: string;
	email?: string;
	telephone?: string;
	info?: string; // champs libre optionnel
	userType?: IUserType;
	platformList?: IPlatformList[];
	/** the temporary password must be replaced at first sign-in; true when omitted */
	mustChangePassword?: boolean;
}

export interface IUserCreationResult extends IUser {
	/** Returned only by POST /users. It is never persisted in clear text. */
	initialPassword: string;
}

export interface IUserPasswordResetResult {
	userName: string;
	/** Returned only once by POST /users/{userId}/resetPassword. */
	temporaryPassword: string;
}

export interface IUpdateUserPassword {
	authAdminPassword?: string;
	userLastPassword?: string;
	newPassword: string;
}

export interface IUserUpdateParams {
	userName?: string;
	email?: string;
	telephone?: string;
	info?: string; // champs libre optionnel
	mustChangePassword?: boolean;
	userType?: IUserType;
	platformList?: IPlatformList[];
}
export interface IAuthAdminUpdateParams {
	userName: string;
	oldPassword?: string;
	newPassword?: string;
	email?: string;
	telephone?: string;
	info?: string; // champs libre optionnel
}

export interface IUserLoginParams {
	userName: string;
	password: string;
	/** sent by a platform (API BOS) opening a browser session: the SHA-256 (base64url) of the browser's binding secret */
	browserBinding?: string;
}

export interface IAuthAdminLoginParams extends IUserLoginParams {
	/** required when the account still has its temporary password: it is replaced before the session opens */
	newPassword?: string;
}
export interface IUserLogs extends ILog {}
