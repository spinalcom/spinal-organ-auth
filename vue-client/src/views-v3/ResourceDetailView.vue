<script setup>
import { computed, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import AppIcon from "../components/AppIcon.vue";
import { resources } from "../config/resources";
import { api, deleteItem, fetchItem, getErrorMessage } from "../services/api";
import { askConfirmation, notify, ui } from "../services/ui";
import { locale, t } from "../services/i18n";

const route = useRoute();
const props = defineProps({ resourceKey: { type: String, required: true } });
const router = useRouter();
const item = ref({});
const loading = ref(true);
const syncingPlatformData = ref(false);
const loadError = ref("");
const profileLists = ref({ user: [], app: [] });
const platformServers = ref([]);
const profilesLoading = ref(false);
const serversLoading = ref(false);
const profileError = ref("");
const serverError = ref("");
const resource = computed(() => resources[props.resourceKey]);
const primaryName = computed(() => item.value.name || item.value.userName || t("Details for {resource}", { resource: t(resource.value.singular) }));
const canManageUser = computed(() =>
  props.resourceKey === "users" &&
  typeof item.value.userName === "string" &&
  item.value.userName.toLowerCase() !== "authadmin"
);
const canManagePlatform = computed(() =>
  props.resourceKey === "platforms" &&
  typeof route.query.id === "string" &&
  Boolean(route.query.id.trim())
);
const canManageApplication = computed(() =>
  props.resourceKey === "applications" &&
  typeof route.query.id === "string" &&
  Boolean(route.query.id.trim())
);
const platformRelationGroups = computed(() => [
  { key: "servers", title: "Authentication servers", icon: "server", items: platformServers.value },
  { key: "user", title: "User profiles", icon: "users", items: profileLists.value.user },
  { key: "app", title: "Application profiles", icon: "apps", items: profileLists.value.app }
]);
const platformRelationsLoading = computed(() => profilesLoading.value || serversLoading.value);
const sensitiveKey = /token|secret|password|credential/i;
const details = computed(() => {
  const priority = new Map(resource.value.columns.map((column, index) => [column.key, index]));
  return Object.entries(item.value || {})
    .filter(([key, value]) => !["id", "_id"].includes(key) && !sensitiveKey.test(key) && value !== null && value !== undefined)
    .sort(([leftKey], [rightKey]) => (priority.get(leftKey) ?? Number.MAX_SAFE_INTEGER) - (priority.get(rightKey) ?? Number.MAX_SAFE_INTEGER));
});

function sanitize(value) {
  if (Array.isArray(value)) return value.map(sanitize);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([key, nestedValue]) => [key, sensitiveKey.test(key) ? "••••••••" : sanitize(nestedValue)]));
}
function display(key, value) {
  if (key === "blocked") return t(value ? "Blocked" : "Active");
  if (key === "userType") return t(value === "Super User" ? "Admin" : value || "—");
  if (/(date|time)$/i.test(key) && /^\d{10,13}$/.test(String(value))) {
    const timestamp = Number(value) * (String(value).length === 10 ? 1000 : 1);
    return new Intl.DateTimeFormat(locale.value === "fr" ? "fr-FR" : "en-GB", { dateStyle: "medium", timeStyle: "short" }).format(new Date(timestamp));
  }
  if (Array.isArray(value)) return value.length ? value.map((entry) => entry.name || entry.platformName || entry.userProfileName || JSON.stringify(sanitize(entry))).join(", ") : t("None");
  if (typeof value === "object") return JSON.stringify(sanitize(value), null, 2);
  return String(value || "—");
}
function detailIcon(key) {
  const icons = {
    userName: "users",
    email: "mail",
    userType: "users",
    platformList: "building",
    telephone: "phone",
    info: "info",
    clientId: "key",
    clientSecret: "key",
    grant_types: "key"
  };
  if (icons[key]) return icons[key];
  if (/(date|time|At)$/i.test(key)) return "history";
  if (/(url|uri)$/i.test(key)) return "link";
  if (/profile|platform/i.test(key)) return "building";
  return resource.value.icon;
}
function detailLabel(key) {
  const label = resource.value.fields?.find((field) => field.key === key)?.label ||
    resource.value.columns.find((column) => column.key === key)?.label;
  return t(label || key.replace(/([A-Z])/g, " $1"));
}
function relationName(group, entry) {
  return entry.name || entry.label || entry.userProfileName || entry.appProfileName || t("None");
}
function relationMeta(group, entry) {
  if (group.key === "servers") {
    return [entry.authentication_method, entry.type, entry.id].filter(Boolean).join(" · ");
  }
  return entry.id || entry.userProfileId || entry.appProfileId || "—";
}
async function resetUserPassword() {
  if (!canManageUser.value || typeof route.query.id !== "string") return;
  const confirmed = await askConfirmation(
    t("Reset password for {user}? The current password will stop working immediately.", { user: item.value.userName }),
    t("Reset password")
  );
  if (!confirmed) return;

  try {
    const { data } = await api.post(`/users/${encodeURIComponent(route.query.id)}/resetPassword`);
    ui.credentials = {
      title: t("New temporary password"),
      items: [
        { label: t("Username"), value: data.userName },
        { label: t("Temporary password"), value: data.temporaryPassword }
      ]
    };
    notify(t("Password reset. The temporary password will only be shown once."), "success");
  } catch (error) {
    notify(getErrorMessage(error));
  }
}
async function toggleUserBlocked() {
  if (!canManageUser.value || typeof route.query.id !== "string") return;
  const block = !item.value.blocked;
  const confirmed = await askConfirmation(
    block
      ? t("Block {user}? The user is signed out at once and can no longer sign in, until unblocked.", { user: item.value.userName })
      : t("Unblock {user}? The user can sign in again.", { user: item.value.userName }),
    t(block ? "Block" : "Unblock")
  );
  if (!confirmed) return;

  try {
    const { data } = await api.put(`/users/${encodeURIComponent(route.query.id)}/${block ? "block" : "unblock"}`);
    item.value = data;
    notify(t(block ? "User blocked." : "User unblocked."), "success");
  } catch (error) {
    notify(t(getErrorMessage(error)));
  }
}
async function removeUser() {
  if (!canManageUser.value || typeof route.query.id !== "string") return;
  const confirmed = await askConfirmation(
    t('Delete user "{user}"? This action cannot be undone.', { user: item.value.userName }),
    t("Delete user")
  );
  if (!confirmed) return;

  try {
    await deleteItem(resource.value, route.query.id);
    notify(t("User deleted."), "success");
    router.push({ name: "Users" });
  } catch (error) {
    notify(getErrorMessage(error));
  }
}
async function rotatePlatformSecret() {
  if (!canManagePlatform.value) return;
  const confirmed = await askConfirmation(
    t("The current client secret will be invalidated immediately. The new secret will only be shown once."),
    t("Rotate client secret")
  );
  if (!confirmed) return;

  try {
    const { data } = await api.post(`/platforms/${encodeURIComponent(route.query.id)}/rotateSecret`);
    ui.credentials = {
      title: t("New client secret"),
      instructions: t("For an existing BOS, open the authentication platform settings in BOS and select Configure client secret. Do not register the platform again."),
      items: [
        { label: t("Client ID"), value: data.clientId },
        { label: t("Client Secret"), value: data.clientSecret }
      ]
    };
    notify(t("Client secret rotated. Copy it now; it will not be shown again."), "success");
  } catch (error) {
    notify(getErrorMessage(error));
  }
}
async function removePlatform() {
  if (!canManagePlatform.value) return;
  const confirmed = await askConfirmation(
    t('Delete platform "{platform}"? This action cannot be undone.', { platform: item.value.name }),
    t("Delete platform")
  );
  if (!confirmed) return;

  try {
    await deleteItem(resource.value, route.query.id);
    notify(t("Platform deleted."), "success");
    router.push({ name: "Platforms" });
  } catch (error) {
    notify(getErrorMessage(error));
  }
}
async function rotateApplicationSecret() {
  if (!canManageApplication.value) return;
  const confirmed = await askConfirmation(
    t("The current client secret will be invalidated immediately. The new secret will only be shown once."),
    t("Rotate client secret")
  );
  if (!confirmed) return;

  try {
    const { data } = await api.post(`/applications/${encodeURIComponent(route.query.id)}/rotateSecret`);
    ui.credentials = {
      title: t("New client secret"),
      items: [
        { label: t("Client ID"), value: data.clientId },
        { label: t("Client Secret"), value: data.clientSecret }
      ]
    };
    notify(t("Client secret rotated. Copy it now; it will not be shown again."), "success");
  } catch (error) {
    notify(getErrorMessage(error));
  }
}
async function removeApplication() {
  if (!canManageApplication.value) return;
  const confirmed = await askConfirmation(
    t('Delete application "{application}"? This action cannot be undone.', { application: item.value.name }),
    t("Delete application")
  );
  if (!confirmed) return;

  try {
    await deleteItem(resource.value, route.query.id);
    notify(t("Application deleted."), "success");
    router.push({ name: "Applications" });
  } catch (error) {
    notify(getErrorMessage(error));
  }
}
async function syncPlatformData() {
  if (!canManagePlatform.value || syncingPlatformData.value) return;

  syncingPlatformData.value = true;
  try {
    const { data: updatedPlatform } = await api.post(`/platforms/updatePlatformData/${encodeURIComponent(route.query.id)}`);
    item.value = updatedPlatform;
    profilesLoading.value = true;
    try {
      const platformId = encodeURIComponent(route.query.id);
      const [userResponse, appResponse] = await Promise.all([
        api.get(`/platforms/${platformId}/getUserProfileList`),
        api.get(`/platforms/${platformId}/getAppProfileList`)
      ]);
      profileLists.value = {
        user: Array.isArray(userResponse.data) ? userResponse.data : [],
        app: Array.isArray(appResponse.data) ? appResponse.data : []
      };
      profileError.value = "";
      notify(t("Platform data synchronized."), "success");
    } catch (error) {
      profileError.value = getErrorMessage(error);
      notify(`${t("Platform data was synchronized, but its profiles could not be refreshed.")} ${profileError.value}`);
    } finally {
      profilesLoading.value = false;
    }
  } catch (error) {
    notify(getErrorMessage(error));
  } finally {
    syncingPlatformData.value = false;
  }
}
onMounted(async () => {
  if (typeof route.query.id !== "string" || !route.query.id.trim()) {
    loadError.value = t("The item ID is missing.");
    loading.value = false;
    return;
  }
  try {
    item.value = await fetchItem(resource.value, route.query.id);
  } catch (error) {
    loadError.value = getErrorMessage(error);
    notify(loadError.value);
    loading.value = false;
    return;
  }
  loading.value = false;
  if (props.resourceKey === "platforms") {
    profilesLoading.value = true;
    serversLoading.value = true;
    const platformId = encodeURIComponent(route.query.id);
    const [profilesResult, serversResult] = await Promise.allSettled([
      Promise.all([
        api.get(`/platforms/${platformId}/getUserProfileList`),
        api.get(`/platforms/${platformId}/getAppProfileList`)
      ]),
      api.get(`/platforms/${platformId}/loginServers`)
    ]);

    if (profilesResult.status === "fulfilled") {
      const [userResponse, appResponse] = profilesResult.value;
      profileLists.value = {
        user: Array.isArray(userResponse.data) ? userResponse.data : [],
        app: Array.isArray(appResponse.data) ? appResponse.data : []
      };
    } else {
      profileError.value = getErrorMessage(profilesResult.reason);
      notify(profileError.value);
    }

    if (serversResult.status === "fulfilled") {
      platformServers.value = Array.isArray(serversResult.value.data) ? serversResult.value.data : [];
    } else {
      serverError.value = getErrorMessage(serversResult.reason);
      notify(serverError.value);
    }

    profilesLoading.value = false;
    serversLoading.value = false;
  }
});
</script>

<template>
  <section class="workspace-view detail-view" :class="{ 'platform-detail-view': props.resourceKey === 'platforms' }">
    <button class="back-link" @click="router.back()"><AppIcon name="arrowLeft" :size="17" /> {{ t("Back") }}</button>
    <header class="view-header compact"><div><p class="eyebrow">{{ t(resource.label).toUpperCase() }}</p><h2>{{ primaryName }}</h2><p>{{ t("Information and configuration for this {resource}.", { resource: t(resource.singular) }) }}</p></div><div class="detail-actions"><button v-if="canManageUser" class="button secondary" @click="resetUserPassword"><AppIcon name="key" :size="17" /> {{ t("Reset password") }}</button><button v-if="canManageUser" class="button secondary" @click="toggleUserBlocked"><AppIcon :name="item.blocked ? 'unlock' : 'lock'" :size="17" /> {{ t(item.blocked ? "Unblock" : "Block") }}</button><button v-if="canManageUser" class="button danger" @click="removeUser"><AppIcon name="trash" :size="17" /> {{ t("Delete") }}</button><template v-if="canManagePlatform"><button class="button secondary" :disabled="syncingPlatformData" @click="syncPlatformData"><AppIcon name="sync" :size="17" /> {{ t("Synchronize platform data") }}</button><button class="button secondary" @click="rotatePlatformSecret"><AppIcon name="key" :size="17" /> {{ t("Rotate client secret") }}</button><button class="button danger" @click="removePlatform"><AppIcon name="trash" :size="17" /> {{ t("Delete") }}</button></template><template v-if="canManageApplication"><button class="button secondary" @click="rotateApplicationSecret"><AppIcon name="key" :size="17" /> {{ t("Rotate client secret") }}</button><button class="button danger" @click="removeApplication"><AppIcon name="trash" :size="17" /> {{ t("Delete") }}</button></template><router-link v-if="resource.editRoute" :to="{ name: resource.editRoute, query: { id: route.query.id } }" class="button primary"><AppIcon name="edit" :size="17" /> {{ t("Edit") }}</router-link></div></header>
    <div class="surface-panel detail-panel">
      <div v-if="loading" class="loading-line"></div>
      <div v-else-if="loadError" class="inline-alert" role="alert">{{ t("Unable to load details.") }} {{ loadError }}</div>
      <template v-else>
        <div class="detail-identity"><span class="detail-icon"><AppIcon :name="resource.icon" :size="28" /></span><div><strong>{{ primaryName }}</strong></div></div>
        <dl class="detail-grid" :class="{ 'platform-detail-grid': props.resourceKey === 'platforms' }"><div v-for="([key, value]) in details" :key="key"><dt><AppIcon :name="detailIcon(key)" :size="14" />{{ detailLabel(key) }}</dt><dd :class="{ json: typeof value === 'object' && !Array.isArray(value) }">{{ display(key, value) }}</dd></div></dl>
        <section v-if="props.resourceKey === 'platforms'" class="platform-profiles">
          <header><div><span class="eyebrow">{{ t("PLATFORM RELATIONS") }}</span><h3>{{ t("Linked servers and synchronized profiles") }}</h3></div><span>{{ t("{count} servers · {profiles} profiles", { count: platformServers.length, profiles: profileLists.user.length + profileLists.app.length }) }}</span></header>
          <div v-if="platformRelationsLoading" class="loading-line"></div>
          <template v-else>
            <div v-if="profileError" class="inline-alert" role="alert">{{ t("Unable to load profiles.") }} {{ profileError }}</div>
            <div v-if="serverError" class="inline-alert" role="alert">{{ t("Unable to load authentication servers.") }} {{ serverError }}</div>
            <div class="profile-list-grid platform-relation-grid">
              <article v-for="group in platformRelationGroups" :key="group.key" class="profile-list-card">
                <h4><span class="nav-item-icon"><AppIcon :name="group.icon" :size="17" /></span>{{ t(group.title) }}<b>{{ group.items.length }}</b></h4>
                <ul v-if="group.items.length"><li v-for="entry in group.items" :key="entry.id || entry.userProfileId || entry.appProfileId || relationName(group, entry)"><span><strong>{{ relationName(group, entry) }}</strong><small>{{ relationMeta(group, entry) }}</small></span><i></i></li></ul>
                <p v-else>{{ group.key === "servers" ? t("No authentication servers linked.") : t("No profiles available.") }}</p>
              </article>
            </div>
          </template>
        </section>
      </template>
    </div>
  </section>
</template>
