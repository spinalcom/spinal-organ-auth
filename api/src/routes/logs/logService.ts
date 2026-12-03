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

import { LOG_TYPE, AUTH_SERVICE_LOG_RELATION_NAME, AUTH_SERVICE_LOG_CATEGORY_RELATION_NAME, LOG_LIST, USER_LOG_CATEGORY_TYPE, APPLICATION_LOG_CATEGORY_TYPE, PLATFORM_LOG_CATEGORY_TYPE, ADMIN_LOG_CATEGORY_TYPE, USER_LOG_EVENT_TYPE, APPLICATION_LOG_EVENT_TYPE, PLATFORM_LOG_EVENT_TYPE, ADMIN_LOG_EVENT_TYPE, USER_REQUEST_EVENT_LOG_TYPE, APPLICATION_REQUEST_EVENT_LOG_TYPE, PLATFORM_REQUEST_EVENT_LOG_TYPE, ADMIN_REQUEST_EVENT_LOG_TYPE, AUTH_SERVICE_LOG_USER_EVENT_RELATION_NAME, AUTH_SERVICE_LOG_APPLICATION_EVENT_RELATION_NAME, AUTH_SERVICE_LOG_PLATFORM_EVENT_RELATION_NAME, AUTH_SERVICE_LOG_ADMIN_EVENT_RELATION_NAME, AUTH_SERVICE_LOG_REQUEST_EVENT_RELATION_NAME, AUTH_SERVICE_RELATION_TYPE_PTR_LST, USER_LOG_TYPE, PLATFORM_LIST, AUTH_SERVICE_PLATFORM_RELATION_NAME, USER_LOG_CATEGORY_NAME, APPLICATION_LOG_CATEGORY_NAME, PLATFORM_LOG_CATEGORY_NAME, ADMIN_LOG_CATEGORY_NAME, EVENTS_NAMES, EVENTS_REQUEST_NAMES } from "../../constant";
import { SpinalGraphService, SpinalGraph, SpinalContext, SpinalNode } from "spinal-env-viewer-graph-service";
import SpinalMiddleware from "../../spinalMiddleware";
import { ILog } from "./log.model";
import { PlatformService } from "../platform/platformServices";
import { getAuditActor } from "./auditContext";

export class LogsService {
	static instance: LogsService;
	public context: SpinalContext | null = null;

	private constructor() {}

	public static getInstance(): LogsService {
		if (!this.instance) this.instance = new LogsService();
		return this.instance;
	}

	public async getLogsContext(): Promise<SpinalContext> {
		const graph = await SpinalMiddleware.getInstance().getGraph();
		return graph.getContext(LOG_LIST);
	}

	public async createLogsContext() {
		const graph = await SpinalMiddleware.getInstance().getGraph();
		const context = new SpinalContext(LOG_LIST);
		return graph.addContext(context);
	}

	public async createUserLogsCategory() {
		const context = await this.getLogsContext();
		const node = new SpinalNode(USER_LOG_CATEGORY_NAME, USER_LOG_CATEGORY_TYPE);
		const nodeNames = [EVENTS_NAMES.CONNECTION, EVENTS_NAMES.EDIT, EVENTS_NAMES.CREATE, EVENTS_NAMES.DELETE];
		await this.createEventLogNodes(node, context, nodeNames, USER_LOG_EVENT_TYPE, AUTH_SERVICE_LOG_USER_EVENT_RELATION_NAME);
		return node;
	}

	public async createApplicationLogsCategory() {
		const context = await this.getLogsContext();
		const node = new SpinalNode(APPLICATION_LOG_CATEGORY_NAME, APPLICATION_LOG_CATEGORY_TYPE);
		const nodeNames = [EVENTS_NAMES.CONNECTION, EVENTS_NAMES.EDIT, EVENTS_NAMES.CREATE, EVENTS_NAMES.DELETE];
		await this.createEventLogNodes(node, context, nodeNames, APPLICATION_LOG_EVENT_TYPE, AUTH_SERVICE_LOG_APPLICATION_EVENT_RELATION_NAME);
		return node;
	}

	public async createPlatformLogsCategory() {
		const context = await this.getLogsContext();
		const node = new SpinalNode(PLATFORM_LOG_CATEGORY_NAME, PLATFORM_LOG_CATEGORY_TYPE);
		const nodeNames = [EVENTS_NAMES.REGISTER, EVENTS_NAMES.PUSH_DATA, EVENTS_NAMES.UPDATE_TOKEN, EVENTS_NAMES.DELETE, EVENTS_NAMES.EDIT];
		await this.createEventLogNodes(node, context, nodeNames, PLATFORM_LOG_EVENT_TYPE, AUTH_SERVICE_LOG_PLATFORM_EVENT_RELATION_NAME);
		return node;
	}

	public async createAdminLogsCategory() {
		const context = await this.getLogsContext();
		const node = new SpinalNode(ADMIN_LOG_CATEGORY_NAME, ADMIN_LOG_CATEGORY_TYPE);
		const nodeNames = [EVENTS_NAMES.CONNECTION, EVENTS_NAMES.CREATE, EVENTS_NAMES.EDIT];
		await this.createEventLogNodes(node, context, nodeNames, ADMIN_LOG_EVENT_TYPE, AUTH_SERVICE_LOG_ADMIN_EVENT_RELATION_NAME);
		return node;
	}

	public async createLogTree(): Promise<SpinalNode[]> {
		const promises = [this.createUserLogsCategory(), this.createApplicationLogsCategory(), this.createPlatformLogsCategory(), this.createAdminLogsCategory()];
		const nodes = await Promise.all(promises);
		const context = await this.getLogsContext();
		const result: SpinalNode[] = [];
		for (const node of nodes) {
			result.push(await context.addChildInContext(node, AUTH_SERVICE_LOG_CATEGORY_RELATION_NAME, AUTH_SERVICE_RELATION_TYPE_PTR_LST));
		}
		return result;
	}

	public async createEventLogNodes(parent: SpinalNode, contextNode: SpinalNode, nodeNames: string[], nodeType: string, relationFromParentName: string) {
		const nodes = await Promise.all(nodeNames.map((name) => this.createEventTypeGraph(parent, new SpinalNode(name, nodeType), contextNode)));
		await Promise.all(nodes.map((node) => parent.addChildInContext(node, relationFromParentName, AUTH_SERVICE_RELATION_TYPE_PTR_LST, contextNode)));
	}

	public async createEventTypeGraph(category: SpinalNode, eventLogNode: SpinalNode, context?: SpinalContext) {
		const eventLogType = eventLogNode.getType().get();

		switch (eventLogType) {
			case USER_LOG_EVENT_TYPE:
				await this.createEventRequestsUserLogs(eventLogNode, context);
				break;
			case APPLICATION_LOG_EVENT_TYPE:
				await this.createEventRequestsApplicationLogs(eventLogNode, context);
				break;
			case PLATFORM_LOG_EVENT_TYPE:
				await this.createEventRequestsPlatformLogs(eventLogNode, context);

				break;
			case ADMIN_LOG_EVENT_TYPE:
				await this.createEventRequestsAdminLogs(eventLogNode, context);
				break;
		}

		return eventLogNode;
	}

	public createEventRequestNodes(names: string[], type: string) {
		return names.map((name) => new SpinalNode(name, type));
	}

	public async createNode(context: SpinalContext<any>, category: SpinalNode<any>, nodeType: string, nodeName: string, parent: SpinalNode<any>, relationName: string, relationType: string) {
		const nodeObject = {
			type: nodeType,
			name: nodeName,
		};
		const nodeId = SpinalGraphService.createNode(nodeObject, undefined);
		await SpinalGraphService.addChildInContext(parent.getId().get(), nodeId, context.getId().get(), relationName, relationType);
	}

	public async createEventRequestsUserLogs(eventLog: SpinalNode, context?: SpinalContext) {
		let names: string[] = [];
		context = context || (await this.getLogsContext());
		if (!context) throw new Error("Logs context not found");

		const eventName = eventLog.getName().get();
		switch (eventName) {
			case EVENTS_NAMES.CONNECTION:
				names = [EVENTS_REQUEST_NAMES.LOGIN_VALID, EVENTS_REQUEST_NAMES.USER_VALID_UNKNOWN_PASSWORD, EVENTS_REQUEST_NAMES.USER_NOT_VALID];
				break;
			case EVENTS_NAMES.CREATE:
				names = [EVENTS_REQUEST_NAMES.CREATE_VALID, EVENTS_REQUEST_NAMES.CREATE_NOT_VALID];
				break;
			case EVENTS_NAMES.EDIT:
				names = [EVENTS_REQUEST_NAMES.EDIT_VALID, EVENTS_REQUEST_NAMES.EDIT_NOT_VALID];
				break;
			case EVENTS_NAMES.DELETE:
				names = [EVENTS_REQUEST_NAMES.DELETE_VALID, EVENTS_REQUEST_NAMES.DELETE_NOT_VALID];
				break;
		}

		const nodes = this.createEventRequestNodes(names, USER_REQUEST_EVENT_LOG_TYPE);
		return Promise.all(nodes.map((node) => eventLog.addChildInContext(node, AUTH_SERVICE_LOG_REQUEST_EVENT_RELATION_NAME, AUTH_SERVICE_RELATION_TYPE_PTR_LST, context)));
	}

	public async createEventRequestsApplicationLogs(eventLog: SpinalNode, context?: SpinalContext) {
		let names: string[] = [];
		context = context || (await this.getLogsContext());
		if (!context) throw new Error("Logs context not found");
		const eventName = eventLog.getName().get();
		switch (eventName) {
			case EVENTS_NAMES.CONNECTION:
				names = [EVENTS_REQUEST_NAMES.LOGIN_VALID, EVENTS_REQUEST_NAMES.LOGIN_NOT_VALID];
				break;
			case EVENTS_NAMES.CREATE:
				names = [EVENTS_REQUEST_NAMES.CREATE_VALID, EVENTS_REQUEST_NAMES.CREATE_NOT_VALID];
				break;
			case EVENTS_NAMES.EDIT:
				names = [EVENTS_REQUEST_NAMES.EDIT_VALID, EVENTS_REQUEST_NAMES.EDIT_NOT_VALID];
				break;
			case EVENTS_NAMES.DELETE:
				names = [EVENTS_REQUEST_NAMES.DELETE_VALID, EVENTS_REQUEST_NAMES.DELETE_NOT_VALID];
				break;
		}

		const nodes = this.createEventRequestNodes(names, APPLICATION_REQUEST_EVENT_LOG_TYPE);
		return Promise.all(nodes.map((node) => eventLog.addChildInContext(node, AUTH_SERVICE_LOG_REQUEST_EVENT_RELATION_NAME, AUTH_SERVICE_RELATION_TYPE_PTR_LST, context)));
	}

	public async createEventRequestsPlatformLogs(eventLog: SpinalNode, context?: SpinalContext) {
		let names: string[] = [];
		context = context || (await this.getLogsContext());
		if (!context) throw new Error("Logs context not found");
		const eventName = eventLog.getName().get();
		switch (eventName) {
			case EVENTS_NAMES.REGISTER:
				names = [EVENTS_REQUEST_NAMES.REGISTER_VALID, EVENTS_REQUEST_NAMES.REGISTER_NOT_VALID];
				break;
			case EVENTS_NAMES.PUSH_DATA:
				names = [EVENTS_REQUEST_NAMES.PUSH_DATA, EVENTS_REQUEST_NAMES.PUSH_DATA_NOT_VALID];
				break;
			case EVENTS_NAMES.DELETE:
				names = [EVENTS_REQUEST_NAMES.DELETE_VALID, EVENTS_REQUEST_NAMES.DELETE_NOT_VALID];
				break;
			case EVENTS_NAMES.UPDATE_TOKEN:
				names = [EVENTS_REQUEST_NAMES.UPDATE_TOKEN_VALID, EVENTS_REQUEST_NAMES.UPDATE_TOKEN_NOT_VALID];
				break;
			case EVENTS_NAMES.EDIT:
				names = [EVENTS_REQUEST_NAMES.EDIT_VALID, EVENTS_REQUEST_NAMES.EDIT_NOT_VALID];
				break;
		}

		const nodes = this.createEventRequestNodes(names, PLATFORM_REQUEST_EVENT_LOG_TYPE);
		return Promise.all(nodes.map((node) => eventLog.addChildInContext(node, AUTH_SERVICE_LOG_REQUEST_EVENT_RELATION_NAME, AUTH_SERVICE_RELATION_TYPE_PTR_LST, context)));
	}

	public async createEventRequestsAdminLogs(eventLog: SpinalNode, context?: SpinalContext) {
		let names: string[] = [];
		context = context || (await this.getLogsContext());
		if (!context) throw new Error("Logs context not found");
		const eventName = eventLog.getName().get();
		switch (eventName) {
			case EVENTS_NAMES.CONNECTION:
				names = [EVENTS_REQUEST_NAMES.CONNECTION_VALID, EVENTS_REQUEST_NAMES.CONNECTION_NOT_VALID];
				break;
			case EVENTS_NAMES.CREATE:
				names = [EVENTS_REQUEST_NAMES.CREATE_VALID, EVENTS_REQUEST_NAMES.CREATE_NOT_VALID];
				break;
			case EVENTS_NAMES.EDIT:
				names = [EVENTS_REQUEST_NAMES.EDIT_VALID, EVENTS_REQUEST_NAMES.EDIT_NOT_VALID];
				break;
			case EVENTS_NAMES.DELETE:
				names = [EVENTS_REQUEST_NAMES.DELETE_VALID, EVENTS_REQUEST_NAMES.DELETE_NOT_VALID];
				break;
		}

		const nodes = this.createEventRequestNodes(names, ADMIN_REQUEST_EVENT_LOG_TYPE);
		return Promise.all(nodes.map((node) => eventLog.addChildInContext(node, AUTH_SERVICE_LOG_REQUEST_EVENT_RELATION_NAME, AUTH_SERVICE_RELATION_TYPE_PTR_LST, context)));
	}

	public async getLogCategory(categoryName: string): Promise<SpinalNode | undefined> {
		const context = await this.getLogsContext();
		const categories = await context.getChildren(AUTH_SERVICE_LOG_CATEGORY_RELATION_NAME);

		return categories.find((category) => category.getName().get() === categoryName);
	}

	public async getEventLog(category: SpinalNode | string, eventLog: string): Promise<SpinalNode | undefined> {
		let categoryNode: any = category instanceof SpinalNode && category;
		if (!categoryNode) categoryNode = await this.getLogCategory(category as string);
		if (!categoryNode) throw new Error("Log category not found");

		const relationNames = [AUTH_SERVICE_LOG_USER_EVENT_RELATION_NAME, AUTH_SERVICE_LOG_APPLICATION_EVENT_RELATION_NAME, AUTH_SERVICE_LOG_PLATFORM_EVENT_RELATION_NAME, AUTH_SERVICE_LOG_ADMIN_EVENT_RELATION_NAME];

		const eventLogs = await categoryNode.getChildren(relationNames);

		return eventLogs.find((event: SpinalNode) => event.getName().get() === eventLog);
	}

	public async getEventRequestLog(eventLog: SpinalNode | string, eventRequest: string, category: SpinalNode | string): Promise<SpinalNode | undefined> {
		let eventLogNode: any = eventLog instanceof SpinalNode && eventLog;
		if (!eventLogNode) eventLogNode = await this.getEventLog(category, eventLog as string);
		if (!eventLogNode) throw new Error("Event log not found");

		const eventRequestLogs = await eventLogNode.getChildren([AUTH_SERVICE_LOG_REQUEST_EVENT_RELATION_NAME]);

		return eventRequestLogs.find((event: SpinalNode) => event.getName().get() === eventRequest);
	}

	public async createLog(subjectNode: SpinalNode | undefined, category: string, event: string, action: string, _message: string, details: { changedFields?: string[] } = {}): Promise<void> {
		const context = await this.getLogsContext();
		if (!context) throw new Error("Logs context not found");
		const eventRequestLog = await this.getEventRequestLog(event, action, category);
		if (!eventRequestLog) throw new Error("Event request log not found");

		const subject = subjectNode
			? {
					subjectId: subjectNode.getId().get(),
					subjectName: subjectNode.getName().get(),
					subjectType: subjectNode.getType().get(),
			  }
			: { subjectId: "", subjectName: "", subjectType: "" };
		const outcome = getOutcome(action);
		const requestActor = getAuditActor();
		const actor = requestActor || (outcome === "success" && isAuthenticationEvent(event) && subjectNode
			? { id: subject.subjectId, name: subject.subjectName, type: categoryActorType(category) }
			: undefined);
		const changes = sanitizeChangedFields(details.changedFields);

		const logNode = new SpinalNode("Log", USER_LOG_TYPE);
		logNode.info.add_attr({
			category,
			event,
			action,
			outcome,
			actor: {
				actorId: actor?.id || "",
				actorName: actor?.name || "",
				actorType: actor?.type || "",
			},
			subject,
			changes,
			message: buildAuditMessage(category, event, subject.subjectName, outcome),
			date: Date.now(),
		});

		await eventRequestLog.addChildInContext(logNode, AUTH_SERVICE_LOG_RELATION_NAME, AUTH_SERVICE_RELATION_TYPE_PTR_LST, context);
		if (subjectNode) await subjectNode.addChildInContext(logNode, AUTH_SERVICE_LOG_RELATION_NAME, AUTH_SERVICE_RELATION_TYPE_PTR_LST, context);
		await this.purgeLogs();
	}

	public async purgeLogs() {
		// const logs = await eventRequetsLog.getChildren(AUTH_SERVICE_LOG_RELATION_NAME);
		const logs = await this.getAllLogsNodes();
		logs.sort((a, b) => comparerParDate(a.info.get(), b.info.get()));

		const limitdelete = logs.length - this.getLogLimit();
		const promise = [];
		if (limitdelete > 0) {
			for (let index = 0; index < limitdelete; index++) {
				promise.push(logs[index].removeFromGraph());
			}
		}

		await Promise.all(promise);
	}

	public async getAllEventLogs() {
		const context = await this.getLogsContext();
		const categories = await context.getChildren(AUTH_SERVICE_LOG_CATEGORY_RELATION_NAME);
		const promises = categories.map(async (category) => {
			const relationNames = [AUTH_SERVICE_LOG_USER_EVENT_RELATION_NAME, AUTH_SERVICE_LOG_APPLICATION_EVENT_RELATION_NAME, AUTH_SERVICE_LOG_PLATFORM_EVENT_RELATION_NAME, AUTH_SERVICE_LOG_ADMIN_EVENT_RELATION_NAME];
			return category.getChildren(relationNames);
		});

		return Promise.all(promises).then((result) => {
			return result.flat();
		});
	}

	public async getAllEventRequestLogs() {
		const eventLogs = await this.getAllEventLogs();
		const promises = eventLogs.map(async (eventLog) => eventLog.getChildren(AUTH_SERVICE_LOG_REQUEST_EVENT_RELATION_NAME));

		return Promise.all(promises).then((result) => result.flat());
	}

	public async getAllLogsNodes() {
		const requestsEventLog = await this.getAllEventRequestLogs();
		const promises = requestsEventLog.map(async (requestEventLog) => requestEventLog.getChildren(AUTH_SERVICE_LOG_RELATION_NAME));
		return Promise.all(promises).then((logs) => logs.flat());
	}

	public async deleteLogs(ids: string[]): Promise<number> {
		const requestedIds = new Set(ids);
		const logs = await this.getAllLogsNodes();
		const selectedLogs = logs.filter((log) => requestedIds.has(log.getId().get()));
		for (const log of selectedLogs) {
			const parents = await log.getParents(AUTH_SERVICE_LOG_RELATION_NAME);
			const uniqueParents = new Map(parents.map((parent) => [parent.getId().get(), parent]));
			for (const parent of uniqueParents.values()) {
				await parent.removeChild(log, AUTH_SERVICE_LOG_RELATION_NAME, AUTH_SERVICE_RELATION_TYPE_PTR_LST);
			}
		}
		return selectedLogs.length;
	}

	public async getLogs(): Promise<ILog[]> {
		const logs = await this.getAllLogsNodes();
		return Promise.all(logs.map((log) => this.formatLog(log)));
	}

	public async getPlatformsLogs(): Promise<ILog[]> {
		const context = await PlatformService.getInstance().getContext();
		const platforms = await context.getChildren(AUTH_SERVICE_PLATFORM_RELATION_NAME);
		const promises = platforms.map(async (platform) => platform.getChildren(AUTH_SERVICE_LOG_RELATION_NAME));

		const logs = (await Promise.all(promises)).flat();
		return Promise.all(logs.map((log) => this.formatLog(log)));
	}

	public async formatLog(log: SpinalNode): Promise<ILog> {
		const storedSubject = log.info.subject;
		const storedActor = log.info.actor;
		const subject = storedSubject
			? {
					subjectId: readAttribute(storedSubject.subjectId) || "",
					subjectName: readAttribute(storedSubject.subjectName) || "",
					subjectType: readAttribute(storedSubject.subjectType) || "",
			  }
			: {
					subjectId: readAttribute(storedActor?.actorId) || "",
					subjectName: readAttribute(storedActor?.actorName) || "",
					subjectType: "",
			  };
		const actor = storedSubject
			? {
					actorId: readAttribute(storedActor?.actorId) || "",
					actorName: readAttribute(storedActor?.actorName) || "",
					actorType: readAttribute(storedActor?.actorType) || "",
			  }
			: { actorId: "", actorName: "", actorType: "" };
		const parentsInfo = await getParents(log);
		const category = readAttribute(log.info.category) || "";
		const event = readAttribute(log.info.event) || parentsInfo.Gparent.name;
		const action = readAttribute(log.info.action) || parentsInfo.parent.name;
		const storedOutcome = readAttribute(log.info.outcome);
		const outcome: ILog["outcome"] = storedOutcome === "success" || storedOutcome === "failure" || storedOutcome === "completed" ? storedOutcome : getOutcome(action);
		const storedChanges = readAttribute<unknown>(log.info.changes);

		return {
			id: log.getId().get(),
			type: log.getType().get(),
			name: log.getName().get(),
			date: Number(readAttribute(log.info.date) || 0),
			category,
			event,
			action,
			outcome,
			message: readAttribute(log.info.message) || buildAuditMessage(category, event, subject.subjectName, outcome),
			changes: Array.isArray(storedChanges) ? storedChanges.filter((change): change is string => typeof change === "string") : [],
			actor,
			subject,
			parentsInfo,
		};
	}

	private getLogLimit() {
		const limit = Number.parseInt(process.env.LIMIT_LOG || "", 10);
		return Number.isSafeInteger(limit) && limit > 0 ? limit : 3000;
	}
}

async function getParents(realNode: SpinalNode<any>) {
	const parentsInfo = {
		parent: { id: "", type: "", name: "" },
		Gparent: { id: "", type: "", name: "" },
	};

	const parentsLog = await realNode.getParents(AUTH_SERVICE_LOG_RELATION_NAME);
	for (const parentLog of parentsLog) {
		if ([USER_REQUEST_EVENT_LOG_TYPE, ADMIN_REQUEST_EVENT_LOG_TYPE, APPLICATION_REQUEST_EVENT_LOG_TYPE, PLATFORM_REQUEST_EVENT_LOG_TYPE].includes(parentLog.getType().get())) {
			parentsInfo.parent = {
				id: parentLog.getId().get(),
				type: parentLog.getType().get(),
				name: parentLog.getName().get(),
			};
			const GparentsLog = await parentLog.getParents(AUTH_SERVICE_LOG_REQUEST_EVENT_RELATION_NAME);
			const GparentLog = GparentsLog[0];
			if (!GparentLog) continue;
			parentsInfo.Gparent = {
				id: GparentLog.getId().get(),
				type: GparentLog.getType().get(),
				name: GparentLog.getName().get(),
			};
		}
	}

	return parentsInfo;
}

// Fonction de comparaison pour trier par date
function comparerParDate(log1: ILog, log2: ILog) {
	return log1.date - log2.date;
}

function readAttribute<T = string>(attribute: { get: () => T } | undefined): T | undefined {
	return attribute?.get();
}

export function sanitizeChangedFields(fields: string[] | undefined): string[] {
	const sensitiveFieldPattern = /(password|secret|token|credential|authorization|cookie|private.?key|api.?key)/i;
	return Array.from(new Set((fields || []).filter((field) => typeof field === "string" && !sensitiveFieldPattern.test(field))));
}

function getOutcome(action: string): ILog["outcome"] {
	if (/(not[\s_-]*valid|invalid|fail|error)/i.test(action)) return "failure";
	if (/valid|success/i.test(action)) return "success";
	return "completed";
}

function isAuthenticationEvent(event: string): boolean {
	return event === EVENTS_NAMES.CONNECTION || event === EVENTS_NAMES.REGISTER;
}

function categoryActorType(category: string): "user" | "administrator" | "application" | "platform" {
	if (category === ADMIN_LOG_CATEGORY_NAME) return "administrator";
	if (category === APPLICATION_LOG_CATEGORY_NAME) return "application";
	if (category === PLATFORM_LOG_CATEGORY_NAME) return "platform";
	return "user";
}

function buildAuditMessage(category: string, event: string, subjectName: string, outcome: ILog["outcome"]): string {
	const resource = category === USER_LOG_CATEGORY_NAME
		? "User"
		: category === APPLICATION_LOG_CATEGORY_NAME
			? "Application"
			: category === PLATFORM_LOG_CATEGORY_NAME
				? "Platform"
				: category === ADMIN_LOG_CATEGORY_NAME
					? "Administrator"
					: "Resource";
	const operation = event === EVENTS_NAMES.CONNECTION
		? "authentication"
		: event === EVENTS_NAMES.REGISTER
			? "registration"
			: event === EVENTS_NAMES.PUSH_DATA
				? "data push"
				: event === EVENTS_NAMES.UPDATE_TOKEN
					? "token update"
					: event.toLowerCase();
	const result = outcome === "success" ? "succeeded" : outcome === "failure" ? "failed" : "completed";
	return `${resource} ${operation} ${result}${subjectName ? `: ${subjectName}` : ""}.`;
}
