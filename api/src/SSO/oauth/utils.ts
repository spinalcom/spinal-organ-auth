import { Client, User } from "@node-oauth/oauth2-server";
import { UserService } from "../../routes/authUser/userService";
import { ApplicationService } from "../../routes/authApplication/applicationService";
import { getApplicationScopes, getPasswordChangeScopes, getUserScopes } from "../../scopes";

export function getTokenFromRequest(request) {
	const headerToken = request.get("Authorization");
	const bodyToken = request.body.access_token;

	if ((!!headerToken as any) + !!bodyToken > 1) return null;

	if (headerToken) return getTokenFromRequestHeader(request);

	if (bodyToken) return getTokenFromRequestBody(request);

	return null;
}

function getTokenFromRequestHeader(request) {
	const token = request.get("Authorization");
	const matches = token.match(/^Bearer ([0-9a-zA-Z-._~+/]+=*)$/);

	if (!matches) {
		return null;
	}

	return matches[1];
}

function getTokenFromRequestBody(request) {
	if (request.method === "GET") {
		return null;
	}

	if (!request.is("application/x-www-form-urlencoded")) {
		return null;
	}

	return request.body.access_token;
}

export async function getScope(client_type: "user" | "client", user: User, client: Client) {
	const nodes = await (client_type === "user" ? UserService.getInstance().getUserNodes() : ApplicationService.getInstance().getApplicationNodes());
	const id = client_type === "user" ? user.id : client.id;

	const node = nodes.find((node) => node.getId().get() === id);

	if (client_type === "user" && node?.info.mustChangePassword?.get?.()) return getPasswordChangeScopes();
	return node?.info.scope?.get() || (client_type === "user" ? getUserScopes() : getApplicationScopes());
}
