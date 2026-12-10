<script setup>
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import AppHeader from "./components/AppHeader.vue";
import AppSidebar from "./components/AppSidebar.vue";
import AppIcon from "./components/AppIcon.vue";
import { resources } from "./config/resources";
import { resolveConfirmation, ui } from "./services/ui";
import { locale, setLocale, t } from "./services/i18n";

const route = useRoute();
const router = useRouter();
const standalone = computed(() => route.meta.standalone);
const pageDetailsOpen = ref(false);
watch(locale, (language) => {
  document.documentElement.lang = language;
  document.title = `SpinalCom · ${t("Authentication Administration")}`;
}, { immediate: true });

const pageDetails = computed(() => {
  const resource = resources[route.meta.resource];
  if (!resource) {
    return {
      title: t("Dashboard"),
      description: t("Access resources and administration tools from the navigation menu."),
      items: ["Users and applications", "Platforms and servers", "Unique codes and audit logs"].map((item) => t(item))
    };
  }

  if (route.meta.pageType === "form") {
    const editing = route.meta.mode === "edit";
    return {
      title: `${t(editing ? "Edit" : "Create")} ${t(resource.singular)}`,
      description: t(
        editing ? "Update the information for this {resource}." : "Enter the information needed to create this {resource}.",
        { resource: t(resource.singular) }
      ),
      items: resource.fields.map((field) => `${t(field.label)}${field.required ? ` (${t("required")})` : ""}`)
    };
  }

  if (route.meta.pageType === "detail") {
    return {
      title: t("Details for {resource}", { resource: t(resource.singular) }),
      description: t("View the available information for this {resource}.", { resource: t(resource.singular) }),
      items: resource.fields?.map((field) => t(field.label)) || resource.columns.map((column) => t(column.label))
    };
  }

  const items = resource.columns.map((column) => t(column.label));
  if (route.meta.resource === "codes") {
    items.push(t("Filter codes by availability or usage."), t("Select multiple codes to delete them."));
  }
  return {
    title: t("List: {resource}", { resource: t(resource.label) }),
    description: t("Search and manage the available {resource}.", { resource: t(resource.label).toLowerCase() }),
    items
  };
});

watch(() => route.fullPath, () => {
  pageDetailsOpen.value = false;
});

function handleUnauthorized() {
  if (route.name === "Login" || route.name === "Authorize") return;
  router.replace({ name: "Login", query: { redirect: route.fullPath } });
}

window.addEventListener("auth:unauthorized", handleUnauthorized);
onBeforeUnmount(() => window.removeEventListener("auth:unauthorized", handleUnauthorized));

async function copyCredentials() {
  const text = (ui.credentials?.items || []).map((item) => `${item.label}: ${item.value}`).join("\n");
  await navigator.clipboard?.writeText(text);
}
</script>

<template>
  <div class="app-root" :class="{ 'sidebar-collapsed': ui.sidebarCollapsed }">
    <template v-if="!standalone">
      <AppHeader />
      <AppSidebar />
      <main class="main-canvas"><router-view /></main>
      <button
        class="page-details-toggle"
        type="button"
        :title="t('Page details')"
        :aria-label="t('Show page details')"
        aria-controls="page-details-panel"
        :aria-expanded="pageDetailsOpen"
        @click="pageDetailsOpen = !pageDetailsOpen"
      >
        <AppIcon name="info" :size="22" />
      </button>
      <section
        v-if="pageDetailsOpen"
        id="page-details-panel"
        class="page-details-panel"
        role="region"
        aria-labelledby="page-details-title"
      >
        <header class="page-details-heading">
          <div>
            <p class="eyebrow">{{ t("PAGE INFORMATION") }}</p>
            <h2 id="page-details-title">{{ pageDetails.title }}</h2>
          </div>
          <button type="button" class="icon-button" :aria-label="t('Close page details')" @click="pageDetailsOpen = false">
            <AppIcon name="close" :size="18" />
          </button>
        </header>
        <p>{{ pageDetails.description }}</p>
        <ul v-if="pageDetails.items.length">
          <li v-for="item in pageDetails.items" :key="item">{{ item }}</li>
        </ul>
      </section>
    </template>
    <template v-else>
      <router-view />
      <div class="language standalone-language" role="group" :aria-label="t('Language')">
        <button type="button" :class="{ active: locale === 'fr' }" :aria-pressed="locale === 'fr'" @click="setLocale('fr')">FR</button>
        <button type="button" :class="{ active: locale === 'en' }" :aria-pressed="locale === 'en'" @click="setLocale('en')">EN</button>
      </div>
    </template>

    <Transition name="toast">
      <div v-if="ui.toast" class="toast" :class="ui.toast.type" role="status">{{ ui.toast.message }}</div>
    </Transition>

    <div v-if="ui.confirm" class="modal-layer" @click.self="resolveConfirmation(false)">
      <section class="modal-card" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
        <div class="modal-icon warning"><AppIcon name="trash" :size="23" /></div>
        <h2 id="confirm-title">{{ ui.confirm.title }}</h2>
        <p>{{ ui.confirm.message }}</p>
        <div class="modal-actions"><button class="button secondary" @click="resolveConfirmation(false)">{{ t("Cancel") }}</button><button class="button danger" @click="resolveConfirmation(true)">{{ t("Confirm") }}</button></div>
      </section>
    </div>

    <div v-if="ui.credentials" class="modal-layer">
      <section class="modal-card credentials" role="dialog" aria-modal="true">
        <div class="modal-icon success"><AppIcon name="key" :size="23" /></div>
        <h2>{{ ui.credentials.title }}</h2>
        <p>{{ t("These credentials will not be shown again. Copy them now.") }}</p>
        <p v-if="ui.credentials.instructions">{{ ui.credentials.instructions }}</p>
        <label v-for="item in ui.credentials.items" :key="item.label" class="credential-field"><span>{{ item.label }}</span><input :value="item.value" readonly /></label>
        <div class="modal-actions"><button class="button secondary" @click="copyCredentials">{{ t("Copy all") }}</button><button class="button primary" @click="ui.credentials = null">{{ t("I’ve copied them") }}</button></div>
      </section>
    </div>
  </div>
</template>
