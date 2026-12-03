import axios from "axios";
import { t } from "./i18n";

export const api = axios.create({
  baseURL: "/",
  timeout: 10000,
  withCredentials: true,
  headers: { "Content-Type": "application/json" }
});

let unauthorizedDispatched = false;

api.interceptors.response.use(
  (response) => {
    const url = String(response?.config?.url || "");
    if (url.includes("/users/loginAuthAdmin") || url.includes("/tokens/verifySession")) {
      unauthorizedDispatched = false;
    }
    return response;
  },
  (error) => {
    const status = error?.response?.status;
    const url = String(error?.config?.url || "");
    if (status === 401 && !url.includes("/users/loginAuthAdmin") && !url.includes("/tokens/verifySession") && !unauthorizedDispatched) {
      unauthorizedDispatched = true;
      window.setTimeout(() => window.dispatchEvent(new CustomEvent("auth:unauthorized")), 0);
    }
    return Promise.reject(error);
  }
);

export function getErrorMessage(error) {
  return error?.response?.data?.message || error?.response?.data?.error || error?.message || t("An error occurred.");
}

export async function fetchCollection(resource) {
  const { data } = await api.get(resource.endpoint);
  return Array.isArray(data) ? data : data?.data || data?.items || [];
}

export async function fetchItem(resource, id) {
  const endpoint = resource.detailEndpoint
    ? resource.detailEndpoint.replace(":id", encodeURIComponent(id))
    : `${resource.itemEndpoint || resource.endpoint}/${encodeURIComponent(id)}`;
  const { data } = await api.get(endpoint);
  return data;
}

export async function saveItem(resource, payload, id) {
  const base = resource.itemEndpoint || resource.endpoint;
  if (id) {
    const endpoint = resource.updateEndpoint
      ? resource.updateEndpoint.replace(":id", encodeURIComponent(id))
      : `${base}/${encodeURIComponent(id)}`;
    return (await api.put(endpoint, payload)).data;
  }
  return (await api.post(resource.createEndpoint || base, payload)).data;
}

export async function deleteItem(resource, id) {
  const endpoint = resource.deleteEndpoint
    ? resource.deleteEndpoint.replace(":id", encodeURIComponent(id))
    : `${resource.itemEndpoint || resource.endpoint}/${encodeURIComponent(id)}`;
  return api.delete(endpoint);
}
