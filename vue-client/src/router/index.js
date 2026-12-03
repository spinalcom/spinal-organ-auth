import { createRouter, createWebHistory } from "vue-router";
import DashboardView from "../views-v3/DashboardView.vue";
import UsersPage from "../views-v3/pages/UsersPage.vue";
import ApplicationsPage from "../views-v3/pages/ApplicationsPage.vue";
import PlatformsPage from "../views-v3/pages/PlatformsPage.vue";
import ServersPage from "../views-v3/pages/ServersPage.vue";
import CodesPage from "../views-v3/pages/CodesPage.vue";
import LogsPage from "../views-v3/pages/LogsPage.vue";
import LoginView from "../views-v3/LoginView.vue";
import AuthorizationView from "../views-v3/AuthorizationView.vue";
import NotFoundView from "../views-v3/NotFoundView.vue";
import { api } from "../services/api";
import { session } from "../services/session";

const resourcePages = {
  users: UsersPage,
  applications: ApplicationsPage,
  platforms: PlatformsPage,
  servers: ServersPage,
  codes: CodesPage,
  logs: LogsPage
};

const listRoutes = [
  ["/UsersList", "Users", "users"], ["/Application", "Applications", "applications"],
  ["/PlatformsList", "Platforms", "platforms"], ["/Servers", "Servers", "servers"],
  ["/CodeUnique", "Codes", "codes"], ["/LogsList", "Logs", "logs"]
].map(([path, name, resource]) => ({
  path,
  name,
  component: resourcePages[resource],
  meta: { resource, pageType: "list" }
}));

const formRoutes = [
  ["/AddUser", "AddUser", "users", "create"], ["/EditUser", "EditUser", "users", "edit"],
  ["/AddApp", "AddApp", "applications", "create"], ["/EditApp", "EditApp", "applications", "edit"],
  ["/AddPlatform", "AddPlatform", "platforms", "create"], ["/EditPlatform", "EditPlatform", "platforms", "edit"],
  ["/AddServer", "AddServer", "servers", "create"], ["/EditServer", "EditServer", "servers", "edit"]
].map(([path, name, resource, mode]) => ({
  path,
  name,
  component: resourcePages[resource],
  meta: { resource, mode, pageType: "form" }
}));

const detailRoutes = [
  ["/DetailUser", "DetailUser", "users"], ["/DetailApp", "DetailApp", "applications"],
  ["/DetailPlatform", "DetailPlatform", "platforms"], ["/ServerDetail", "ServerDetail", "servers"]
].map(([path, name, resource]) => ({
  path,
  name,
  component: resourcePages[resource],
  meta: { resource, pageType: "detail" }
}));

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: "/", name: "Dashboard", component: DashboardView },
    ...listRoutes, ...formRoutes, ...detailRoutes,
    { path: "/Login", alias: "/login", name: "Login", component: LoginView, meta: { standalone: true } },
    { path: "/authorize", name: "Authorize", component: AuthorizationView, meta: { standalone: true } },
    { path: "/:pathMatch(.*)*", name: "NotFound", component: NotFoundView }
  ],
  scrollBehavior: () => ({ top: 0 })
});

router.beforeEach(async (to) => {
  const publicRoute = to.meta.standalone || to.name === "Login" || to.name === "Authorize";

  try {
    const { data } = await api.get("/tokens/verifySession");
    session.userName = typeof data?.userName === "string" ? data.userName : "";
    if (to.name === "Login") return { name: "Dashboard" };
    return true;
  } catch {
    session.userName = "";
    if (publicRoute) return true;
    return { name: "Login", query: { redirect: to.fullPath } };
  }
});

export default router;
