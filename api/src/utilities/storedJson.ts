/*
 * Copyright 2026 SpinalCom - www.spinalcom.com
 *
 * This file is part of SpinalCore.
 *
 * Please read all of the following terms and conditions
 * of the Software license Agreement ("Agreement")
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

/**
 * Lists and objects of a token (platformList, scope, client, user) are stored
 * as one JSON string, not as a tree of models.
 *
 * Each model of a tree is a separate object in the hub. When the hub drops one
 * of them (a restart drops the models created in its last seconds, an old
 * connector could send a change with a temporary id), its parent keeps an
 * attribute that points to nothing, and the hub crashes (SIGSEGV) each time it
 * sends the list of tokens holding it. A string has no part to lose.
 */
export function toStoredJson(value: unknown): string {
	return JSON.stringify(value ?? null);
}

/**
 * Reads a value written by toStoredJson, or by the older versions that stored
 * a tree of models: an attribute, a model or a plain value.
 */
export function readStoredJson<T>(attribute: any, fallback: T): T {
	if (attribute === undefined || attribute === null) return fallback;
	const value = typeof attribute?.get === "function" ? attribute.get() : attribute;
	if (value === undefined || value === null) return fallback;
	if (typeof value !== "string") return value as T;

	try {
		const parsed = JSON.parse(value);
		return parsed === null || parsed === undefined ? fallback : (parsed as T);
	} catch (error) {
		return fallback;
	}
}
