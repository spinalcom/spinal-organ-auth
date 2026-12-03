<script setup>
import { computed, onMounted, reactive, ref } from "vue";
import { useRoute } from "vue-router";
import AppIcon from "./AppIcon.vue";
import { navigationGroups, getResourceKey } from "../config/resources";
import { fetchCollection } from "../services/api";
import { ui } from "../services/ui";
import { t } from "../services/i18n";

const route = useRoute();
const query = ref("");
const expanded = reactive({ ACCESS: true, INFRASTRUCTURE: true, SECURITY: true });
const counts = reactive({});

const routeByKey = { users: "Users", applications: "Applications", platforms: "Platforms", servers: "Servers", codes: "Codes", logs: "Logs" };
const filteredGroups = computed(() => {
  const term = query.value.trim().toLowerCase();
  if (!term) return navigationGroups;
  return navigationGroups.map((group) => ({
    ...group,
    items: group.items.filter((item) => t(item.label).toLowerCase().includes(term) || item.label.toLowerCase().includes(term))
  })).filter((group) => group.items.length);
});

function isActive(resource) {
  const key = getResourceKey(resource);
  return route.meta.resource === key;
}

onMounted(async () => {
  await Promise.all(navigationGroups.flatMap((group) => group.items).map(async (resource) => {
    const key = getResourceKey(resource);
    try { counts[key] = (await fetchCollection(resource)).length; } catch { counts[key] = 0; }
  }));
});
</script>

<template>
  <aside class="sidebar" :class="{ open: ui.sidebarOpen }">
    <div class="sidebar-heading">
      <h1>{{ t("Administration") }}</h1>
      <!-- <router-link :to="{ name: 'AddUser' }" class="sidebar-add" aria-label="Add a user"><AppIcon name="plus" :size="18" /></router-link> -->
    </div>
    <label class="sidebar-search">
      <AppIcon name="search" :size="20" />
      <input v-model="query" type="search" :placeholder="t('Search modules…')" />
    </label>

    <nav class="navigation" aria-label="Navigation principale">
      <section v-for="group in filteredGroups" :key="group.label" class="nav-group">
        <button class="group-row" @click="expanded[group.label] = !expanded[group.label]">
          <span>{{ t(group.label) }}</span>
          <!--  <span class="group-count">{{ group.items.length }}</span> -->
          <AppIcon name="down" :size="15" :class="{ rotated: !expanded[group.label] }" />
        </button>
        <div v-show="expanded[group.label]" class="group-items">
          <router-link v-for="resource in group.items" :key="resource.label"
            :to="{ name: routeByKey[getResourceKey(resource)] }" class="nav-item"
            :class="{ active: isActive(resource) }" @click="ui.sidebarOpen = false">
            <span class="nav-item-icon">
              <AppIcon :name="resource.icon" :size="17" />
            </span>
            <span class="nav-copy"><strong>{{ t(resource.label) }}</strong><small>{{ t("Manage {resource}", {
              resource:
                t(resource.label).toLowerCase()
            }) }}</small></span>
            <span class="nav-count">{{ counts[getResourceKey(resource)] ?? '—' }}</span>
            <!-- <span class="status-dot" :class="{ warning: getResourceKey(resource) === 'logs' }"></span> -->
          </router-link>
        </div>
      </section>
    </nav>
  </aside>
  <button v-if="ui.sidebarOpen" class="sidebar-scrim" :aria-label="t('Close navigation')"
    @click="ui.sidebarOpen = false"></button>
</template>
