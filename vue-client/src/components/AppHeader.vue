<script setup>
import { computed, reactive, ref } from "vue";
import { useRouter } from "vue-router";
import AppIcon from "./AppIcon.vue";
import { api, getErrorMessage } from "../services/api";
import { notify, toggleSidebar, ui } from "../services/ui";
import { locale, setLocale, t } from "../services/i18n";
import { session } from "../services/session";

const router = useRouter();
const profileOpen = ref(false);
const passwordDialogOpen = ref(false);
const passwordSaving = ref(false);
const passwordError = ref("");
const passwordForm = reactive({ current: "", next: "", confirmation: "" });
const currentUserName = computed(() => session.userName || t("My account"));
const navigationExpanded = computed(() =>
  window.matchMedia("(max-width: 1000px)").matches
    ? ui.sidebarOpen
    : !ui.sidebarCollapsed
);

function clearPasswordForm() {
  passwordForm.current = "";
  passwordForm.next = "";
  passwordForm.confirmation = "";
  passwordError.value = "";
}

function openPasswordDialog() {
  clearPasswordForm();
  passwordDialogOpen.value = true;
  profileOpen.value = false;
}

function closePasswordDialog() {
  if (passwordSaving.value) return;
  passwordDialogOpen.value = false;
  clearPasswordForm();
}

async function updatePassword() {
  passwordError.value = "";
  if (passwordForm.next !== passwordForm.confirmation) {
    passwordError.value = t("The passwords do not match.");
    return;
  }

  passwordSaving.value = true;
  try {
    await api.put("/users", {
      userName: session.userName || "authAdmin",
      oldPassword: passwordForm.current,
      newPassword: passwordForm.next
    });
    passwordDialogOpen.value = false;
    clearPasswordForm();
    notify(t("Password updated successfully."), "success");
  } catch (error) {
    passwordError.value = t(getErrorMessage(error));
  } finally {
    passwordSaving.value = false;
  }
}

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
          <button type="button" @click="openPasswordDialog">
            {{ t("Change password") }}
          </button>
          <button type="button" @click="logout">
            <AppIcon name="logout" :size="16" /> {{ t("Sign out") }}
          </button>
        </div>
      </div>
    </div>
  </header>

  <div v-if="passwordDialogOpen" class="modal-layer" @click.self="closePasswordDialog">
    <section class="modal-card" role="dialog" aria-modal="true" aria-labelledby="change-password-title">
      <h2 id="change-password-title">{{ t("Change password") }}</h2>
      <p>{{ t("Update the password for your authAdmin account.") }}</p>
      <form @submit.prevent="updatePassword">
        <div class="modal-form-grid">
          <label class="form-field wide">
            <span>{{ t("Current password") }}</span>
            <input v-model="passwordForm.current" type="password" autocomplete="current-password" required />
          </label>
          <label class="form-field wide">
            <span>{{ t("New password") }}</span>
            <input v-model="passwordForm.next" type="password" autocomplete="new-password" minlength="12" required />
            <small class="field-help">{{ t("Password must be at least 12 characters and include an uppercase letter, a lowercase letter, a number, and a symbol.") }}</small>
          </label>
          <label class="form-field wide">
            <span>{{ t("Confirm new password") }}</span>
            <input v-model="passwordForm.confirmation" type="password" autocomplete="new-password" minlength="12" required />
          </label>
        </div>
        <div v-if="passwordError" class="form-field">
          <small class="field-error" role="alert">{{ passwordError }}</small>
        </div>
        <div class="modal-actions">
          <button class="button secondary" type="button" :disabled="passwordSaving" @click="closePasswordDialog">{{ t("Cancel") }}</button>
          <button class="button primary" type="submit" :disabled="passwordSaving">
            {{ passwordSaving ? t("Updating…") : t("Update password") }}
          </button>
        </div>
      </form>
    </section>
  </div>
</template>
