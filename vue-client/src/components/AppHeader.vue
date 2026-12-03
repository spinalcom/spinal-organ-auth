<script setup>
import { computed, ref } from "vue";
import { useRouter } from "vue-router";
import AppIcon from "./AppIcon.vue";
import { api } from "../services/api";
import { toggleSidebar, ui } from "../services/ui";
import { locale, setLocale, t } from "../services/i18n";
import { session } from "../services/session";

const router = useRouter();
const profileOpen = ref(false);
const currentUserName = computed(() => session.userName || t("My account"));
const navigationExpanded = computed(() =>
  window.matchMedia("(max-width: 1000px)").matches
    ? ui.sidebarOpen
    : !ui.sidebarCollapsed
);

async function logout() {
  try { await api.post("/tokens/logout"); } catch { /* local UI logout still applies */ }
  session.userName = "";
  localStorage.removeItem("spinal-organ-auth-user-name");
  router.push({ name: "Login" });
}
</script>

<template>
  <header class="topbar">
    <div class="topbar-brand">
      <button class="icon-button menu-button" :aria-label="t('Show or hide navigation')"
        :aria-expanded="navigationExpanded" @click="toggleSidebar">
        <AppIcon name="menu" :size="21" />
      </button>
      <router-link to="/" class="brand-link" :aria-label="t('SpinalCom home')">
        <img src="../assets/logo.svg" alt="SpinalCom" />
      </router-link>
      <div class="product-selector">
        <span class="product-icon">
          <AppIcon name="building" :size="18" />
        </span>
        <span>{{ t("Authentication Admin") }}</span>
      </div>
    </div>

    <div class="topbar-tools">
      <div class="language" role="group" :aria-label="t('Language')">
        <button type="button" :class="{ active: locale === 'fr' }" :aria-pressed="locale === 'fr'"
          @click="setLocale('fr')">FR</button>
        <button type="button" :class="{ active: locale === 'en' }" :aria-pressed="locale === 'en'"
          @click="setLocale('en')">EN</button>
      </div>
      <div class="profile-wrap">
        <button class="icon-button menu-button" :aria-label="t('Account menu')" @click="profileOpen = !profileOpen">
          <AppIcon name="profile" :size="21" />
        </button>
        <div v-if="profileOpen" class="profile-menu">
          <strong>{{ currentUserName || t("My account") }}</strong>
          <span>{{ t("Administrator") }}</span>
          <button @click="logout">
            <AppIcon name="logout" :size="16" /> {{ t("Sign out") }}
          </button>
        </div>
      </div>
    </div>
  </header>
</template>
