import { SPINAL_RELATION_PTR_LST_TYPE, SpinalContext, SpinalNode } from "spinal-model-graph";
import SpinalMiddleware from "../../spinalMiddleware";
import { REFRESH_TOKEN_CONTEXT_NAME, REFRESH_TOKEN_CONTEXT_TO_NODE_RELATION_NAME, REFRESH_TOKEN_CONTEXT_TYPE, REFRESH_TOKEN_TYPE } from "../../constant";
import { Token, Client, User, RefreshToken } from "@node-oauth/oauth2-server";
import { getRefreshTokenTtlSeconds, hasValidStoredLifetime } from "../../security/tokenLifetime";

export class RefreshTokenService {
	private static _instance: RefreshTokenService;
	public context!: SpinalContext;

	private constructor() {}

	static getInstance(): RefreshTokenService {
		if (!this._instance) {
			this._instance = new RefreshTokenService();
		}
		return this._instance;
	}

	public async init(): Promise<SpinalContext> {
		const graph = await SpinalMiddleware.getInstance().getGraph();
		this.context = await graph.getContext(REFRESH_TOKEN_CONTEXT_NAME);
		if (!this.context) this.context = await graph.addContext(new SpinalContext(REFRESH_TOKEN_CONTEXT_NAME, REFRESH_TOKEN_CONTEXT_TYPE));
		await this.purgeInvalidTokens();
		return this.context;
	}

	public saveRefreshToken(token: Token, client: Client, user: User) {
		if (!token.refreshToken || !token.refreshTokenExpiresAt) {
			throw new Error("Missing refresh token payload");
		}

		const node = new SpinalNode(`${user.name}_token`, REFRESH_TOKEN_TYPE);
		node.info.add_attr({
			refreshToken: token.refreshToken,
			refreshTokenExpiresAt: token.refreshTokenExpiresAt.getTime(),
			createdAt: Date.now(),
			scope: token.scope || [],
			client,
			user,
		});

		return this.context.addChildInContext(node, REFRESH_TOKEN_CONTEXT_TO_NODE_RELATION_NAME, SPINAL_RELATION_PTR_LST_TYPE, this.context);
	}

	public async removeRefreshToken(token: RefreshToken): Promise<boolean> {
		try {
			const node = await this.getRefreshToken(token.refreshToken);
			if (!node) return false;
			await node.removeFromGraph();
			return true;
		} catch (error) {
			return false;
		}
	}

	public async revokeUserRefreshTokens(userId: string): Promise<number> {
		const context = this.context || await this.init();
		const nodes = await context.getChildren(REFRESH_TOKEN_CONTEXT_TO_NODE_RELATION_NAME);
		const matchingTokens = nodes.filter((node) => node.info?.user?.get?.()?.id === userId);
		const removed = await Promise.all(
			matchingTokens.map(async (node) => {
				try {
					await node.removeFromGraph();
					return true;
				} catch (error) {
					return false;
				}
			}),
		);
		return removed.filter(Boolean).length;
	}

	public async getRefreshToken(refreshToken: string): Promise<SpinalNode | undefined> {
		const nodes = await this.context.getChildren(REFRESH_TOKEN_CONTEXT_TO_NODE_RELATION_NAME);
		const node = nodes.find((item) => item.info.refreshToken?.get() === refreshToken);
		if (!node) return;
		if (hasValidStoredLifetime(node.info.createdAt?.get(), node.info.refreshTokenExpiresAt?.get(), getRefreshTokenTtlSeconds())) return node;

		await node.removeFromGraph();
		return;
	}

	public async purgeInvalidTokens(): Promise<number> {
		const nodes = await this.context.getChildren(REFRESH_TOKEN_CONTEXT_TO_NODE_RELATION_NAME);
		const invalid = nodes.filter((node) => !hasValidStoredLifetime(node.info.createdAt?.get(), node.info.refreshTokenExpiresAt?.get(), getRefreshTokenTtlSeconds()));
		await Promise.all(invalid.map((node) => node.removeFromGraph()));
		return invalid.length;
	}
}
