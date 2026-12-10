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

import { CONNECTION_METHODS } from "../../constant";
import { ILog } from "../logs/log.model";

export interface ISAMLAuthenticationInfo {
	issuer: string;
	entryPoint: string;
	cert: string;
	callbackUrl: string;
	logoutUrl?: string;
	serverEntityId?: string;
	/** expected Audience of the assertion; default: issuer */
	audience?: string;
	/** the IdP must sign the whole response (default true; false for an IdP that signs only the assertion) */
	wantAuthnResponseSigned?: boolean | string;
	/** the IdP must sign the assertion (default true) */
	wantAssertionsSigned?: boolean | string;
}

export interface IOAuthAuthenticationInfo {
	clientId: string;
	clientSecret: string;
	callbackUrl?: string;
	grant_type?: string | string[];
	endpoint?: string;
	logoutUrl?: string;
	scopes?: string | string[];
	profileClassifyByPriority?: string[];
}

export interface IOpenIdAuthenticationInfo {
	issuer: string;
	authorizationUrl: string;
	tokenUrl: string;
	userInfoUrl: string;
	clientId: string;
	clientSecret: string;
	callbackUrl: string;
	scope: string[];
	profileClassifyByPriority?: string[];
}

export interface ILocalAuthenticationInfo {
	code_challenge: string;
	code_challenge_method: "S256";
}

export interface IPlatform {
	id?: string;
	name: string;
	type: string;
	statusPlatform: statusPlatform;
	lastSyncTime?: number | null;
	url: string;
	updateUrl?: string;
	vueClientUrl?: string;
	address?: string;
	TokenBosAdmin?: string;
	TokenAdminBos?: string;
	idPlatformOfAdmin?: string;
	clientId: string;
	redirectUrl: string;
	grant_types: string | string[];
	userProfiles?: number;
	appProfiles?: number;
	loginServers?: number;
	profileClassifyByPriority?: string[];
	// authentication_method: CONNECTION_METHODS;
	// authentication_info?: ISAMLAuthenticationInfo | IOAuthAuthenticationInfo | ILocalAuthenticationInfo;
}

export interface IPlatformCreateRequest {
	name: string;
	redirectUrl?: string;
	url: string;
	vueClientUrl?: string;
	updateUrl?: string;
	address?: string;
	grant_types: string | string[];
	profileClassifyByPriority?: string[];
	loginServerIds?: string[];
}

export interface IPlatformCreationResult extends IPlatform {
	/** Returned only once by POST /platforms. */
	clientSecret: string;
}

export interface IPlatformSecretRotationResult {
	clientId: string;
	clientSecret: string;
}

export interface IplateformUpdate {
	TokenBosAdmin: string;
	platformId: string;
	jsonData: IJsonData;
	idPlatformOfAdmin?: string;
	TokenAdminBos?: string;
	URLBos?: string;
	vueClientUrl?: string;
	updateUrl?: string;
}
interface IJsonData {
	userProfileList: IUserProfileListItem[];
	appProfileList: any[];
	organList: any[];
}
interface IUserProfileListItem {
	userProfileId: string;
	label: string;
}

// export interface IPlateformCreationParams {
// 	name: string;
// 	type?: string;
// 	redirectUrl: string;
// 	url?: string;
// 	clientId: string;
// 	clientSecret: string;
// 	[key: string]: any;
// 	statusPlatform?: statusPlatform;
// 	address?: string;
// 	// TokenBosAdmin?: string;
// 	// TokenAdminBos?: string;
// 	// idPlatformOfAdmin?: string;
// }

export interface IPlatformUpdateParams {
	name?: string;
	redirectUrl?: string;
	updateUrl?: string;
	vueClientUrl?: string;
	url?: string;
	address?: string;
	loginServerIds?: string[];
	grant_types?: string[];
}
// export interface IRegisterParams {
// 	platformCreationParms: IPlateformCreationParams;
// 	registerKey: string;
// }

export interface IRegisterParams {
	clientId: string;
	clientSecret: string;
	platformCreationParms?: IPlatformCreateRequest;
}

export interface IRegisterKeyObject {
	id: string;
	name: string;
	type: string;
	value: string;
}

export enum statusPlatform {
	connected = "connected",
	"not connected" = "not connected",
	// "online" = "online",
	// "fail" = "fail",
	// "stop" = "stop",
	// "not registered" = "not registered",
}

export type BosRequestOperation = "sync" | "login-config";

export interface IPlatformLogs extends ILog {}
