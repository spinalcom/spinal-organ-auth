import { readStoredJson } from "../../utilities/storedJson";
import { AuthorizationCode, AuthorizationCodeModel, Client, ClientCredentialsModel, Falsey, PasswordModel, RefreshToken, RefreshTokenModel, Token, User } from "@node-oauth/oauth2-server";
import { ApplicationService } from "../../routes/authApplication/applicationService";
import { TokensService } from "../../routes/tokens/tokenService";
import { UserService } from "../../routes/authUser/userService";
import { AuthorizationCodeService } from "../../routes/tokens/AuthorizationCodeService";
import { RefreshTokenService } from "../../routes/tokens/refreshTokenService";
import { getScope } from "./utils";
import { PlatformService } from "../../routes/platform/platformServices";
import { SpinalNode } from "spinal-model-graph";
import { PLATFORM_TYPE } from "../../constant";
import { hasValidTokenLifetime } from "../../security/tokenLifetime";
const bcrypt = require("bcrypt");

type PlatformClient = Client & { platformId?: string };

/**
 * The client secret is stored hashed with bcrypt. Compare it, never match the stored value in
 * clear: a clear `===` against a hash both refuses the legitimate secret and accepts the hash
 * itself as the secret (pass-the-hash). Legacy records stored in clear keep working ($2 = bcrypt).
 */
async function verifyClientSecret(candidate: string, stored: unknown): Promise<boolean> {
	if (typeof candidate !== "string" || candidate.length === 0 || typeof stored !== "string" || stored.length === 0) return false;
	if (stored.startsWith("$2")) return bcrypt.compare(candidate, stored);
	return candidate === stored;
}

export class AuthServerModel implements AuthorizationCodeModel, ClientCredentialsModel, PasswordModel, RefreshTokenModel {
	private static _instance: AuthServerModel;
	private constructor() {}

	static get instance(): AuthServerModel {
		if (!this._instance) {
			this._instance = new AuthServerModel();
		}
		return this._instance;
	}

	public async getClient(clientId: string, clientSecret: string): Promise<Client | Falsey> {
		const applications = await this._getAllApplications();

		// When a secret is supplied (token endpoint) it is verified against the stored bcrypt hash.
		// When none is supplied (authorize endpoint of the authorization_code flow) the client is
		// matched by id only, as before: the secret is checked later, at the token exchange.
		let appFound: SpinalNode | undefined;
		for (const app of applications) {
			if (clientId !== app.info.clientId?.get()) continue;
			if (clientSecret && !(await verifyClientSecret(clientSecret, app.info.clientSecret?.get()))) continue;
			appFound = app;
			break;
		}
		if (!appFound) return null;

		const platformId = appFound.getType().get() === PLATFORM_TYPE ? appFound.getId().get() : undefined;
		return {
			id: appFound.getId().get(),
			client_id: appFound.info.clientId?.get(),
			grants: appFound.info.grant_types?.get() || [],
			redirectUris: appFound.info.redirectUri?.get() || appFound.info.redirectUrl?.get(),
			...(platformId && { platformId }),
		};
	}

	public saveToken(token: Token, client: Client, user: User): Promise<Token | Falsey> {
		return TokensService.getInstance()
			.saveOAuthToken(token, client, user)
			.then(() => {
				return {
					...token,
					client,
					user,
				};
			})
			.catch((err) => {
				console.error(err);
				return null;
			});
	}

	public async getAccessToken(accessToken: string): Promise<Token | Falsey> {
		const tokens = await TokensService.getInstance().getAllTokensNode();
		const tokenNode = tokens.find((token) => token.info?.token?.get() === accessToken);

		if (!tokenNode) return null;

		const expireDate = tokenNode.info.expieredToken.get();
		const metadata = {
			actor: tokenNode.info.actor?.get(),
			userId: tokenNode.info.userId?.get(),
			applicationId: tokenNode.info.applicationId?.get(),
			mustChangePassword: Boolean(tokenNode.info.mustChangePassword?.get?.()),
			createdToken: tokenNode.info.createdToken?.get(),
			expieredToken: expireDate,
		};
		if (!hasValidTokenLifetime(metadata, undefined)) {
			await TokensService.getInstance().removeToken(tokenNode);
			return null;
		}
		const expirationInMilliseconds = expireDate > 10_000_000_000 ? expireDate : expireDate * 1000;
		return {
			authType: tokenNode.info?.authType?.get(),
			accessToken: tokenNode.info.token.get(),
			accessTokenExpiresAt: (expireDate && new Date(expirationInMilliseconds)) || null,
			client: readStoredJson<any>(tokenNode.info?.client, {}),
			user: readStoredJson<any>(tokenNode.info?.user, {}),
			...(tokenNode.info.scope && { scope: readStoredJson<string[]>(tokenNode.info.scope, []) }),
		};
	}

	public async getUser(username: string, password: string, client: Client): Promise<User | Falsey> {
		const user = await UserService.getInstance().getUserByCredentials(username, password, false, true, true);
		if (!user) return null;

		const platformId = (client as PlatformClient).platformId;
		if (platformId && (await UserService.getInstance().getUserPlatformList(user, platformId)).length === 0) return null;

		const obj = {
			id: user.getId().get(),
			name: user.getName().get(),
			type: user.info?.userType?.get(),
			userName: user.info.userName.get(),
			email: user.info?.email?.get(),
			telephone: user.info?.telephone?.get(),
			mustChangePassword: Boolean(user.info?.mustChangePassword?.get?.()),
		};

		return obj;
	}

	async getUserFromClient(client: Client): Promise<User | Falsey> {
		const applications = await this._getAllApplications();
		const app = applications.find((app) => app.info.clientId?.get() === client.client_id);
		if (!app) return null;

		return {
			id: app.getId().get(),
			name: app.getName().get(),
			type: app.getType().get(),
			appType: app.info.appType?.get(),
			client_id: app.info.clientId?.get(),
			...(app.info.scope && { scope: app.info.scope?.get() }),
		};
	}

	async getAuthorizationCode(authorizationCode: string): Promise<AuthorizationCode | Falsey> {
		const node = await AuthorizationCodeService.getInstance().getAuthorizationCode(authorizationCode);
		if (!node) return null;
		return Object.assign(node.info.get(), { expiresAt: new Date(node.info.expiresAt.get()) });
	}

	async saveAuthorizationCode(code: AuthorizationCode, client: Client, user: User): Promise<AuthorizationCode | Falsey> {
		await AuthorizationCodeService.getInstance().saveReAuthorizationCode(code, client, user);
		return {
			...code,
			client,
			user,
		};
	}

	public revokeAuthorizationCode(code: AuthorizationCode): Promise<boolean> {
		return AuthorizationCodeService.getInstance().removeAuthorizationCode(code);
	}

	public async validateRedirectUri(redirect_uri: string, client: Client): Promise<boolean> {
		try {
			const uris = Array.isArray(client.redirectUris) ? client.redirectUris : [client.redirectUris];
			return !!uris.includes(redirect_uri);
		} catch (error) {
			return false;
		}
	}

	public async verifyScope(token: Token, scope: string[]): Promise<boolean> {
		const tokenScope: unknown = (token as any).scope;
		const grantedScopes = Array.isArray(tokenScope) ? tokenScope : typeof tokenScope === "string" ? tokenScope.split(" ") : [];
		for (const grantedScope of grantedScopes) {
			if (scope.includes(grantedScope)) return true;
		}

		return false;
	}

	public async validateScope(user: User, client: Client, scope?: string[]): Promise<string[] | Falsey> {
		const clientType = user.id === client.id ? "client" : "user";
		const accessScopes = await getScope(clientType, user, client);

		if (!scope) return accessScopes;
		for (const s of scope) {
			if (!accessScopes.includes(s)) return null;
		}

		return scope;
	}

	public async getRefreshToken(refreshToken: string): Promise<RefreshToken | Falsey> {
		const token = await RefreshTokenService.getInstance().getRefreshToken(refreshToken);
		if (!token) return null;

		return Object.assign(token.info.get(), {
			scope: readStoredJson<string[]>(token.info.scope, []),
			client: readStoredJson<any>(token.info.client, {}),
			user: readStoredJson<any>(token.info.user, {}),
			refreshTokenExpiresAt: new Date(token.info.refreshTokenExpiresAt.get()),
		});
	}

	public revokeToken(token: RefreshToken): Promise<boolean> {
		return RefreshTokenService.getInstance().removeRefreshToken(token);
	}

	private _getAllApplications(): Promise<SpinalNode[]> {
		const promises = [ApplicationService.getInstance().getApplicationNodes(), PlatformService.getInstance().getPlatformsNodes()];
		return Promise.allSettled(promises).then((values) => {
			return values.reduce((acc, val) => {
				if (val.status === "fulfilled") {
					acc.push(...val.value);
				}
				return acc;
			}, [] as SpinalNode[]);
		});
	}
}
