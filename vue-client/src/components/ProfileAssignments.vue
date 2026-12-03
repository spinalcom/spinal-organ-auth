<script setup>
import { onMounted, ref } from "vue";
import AppIcon from "./AppIcon.vue";
import { api, fetchCollection, getErrorMessage } from "../services/api";
import { resources } from "../config/resources";
import { notify } from "../services/ui";
import { t } from "../services/i18n";

const props = defineProps({
  modelValue: { type: Array, default: () => [] },
  profileType: { type: String, default: "user" },
  editing: Boolean,
  codePayload: Boolean
});
const emit = defineEmits(["update:modelValue"]);
const platforms = ref([]);
const rows = ref([]);
let nextRowId = 0;

function profileTypeOf(assignment) {
  if (assignment?.appProfile || assignment?.appProfileId) return "app";
  return props.profileType === "both" ? "user" : props.profileType;
}

function newRow(assignment = null) {
  const type = profileTypeOf(assignment);
  const profile = type === "user" ? assignment?.userProfile : assignment?.appProfile;
  return {
    rowId: ++nextRowId,
    type,
    platformId: assignment?.platformId || "",
    profileId: profile?.userProfileAdminId || profile?.appProfileAdminId || profile?.userProfileId || profile?.appProfileId || assignment?.userProfileId || assignment?.appProfileId || "",
    profileBosId: profile?.userProfileBosConfigId || profile?.appProfileBosConfigId || profile?.userProfileId || profile?.appProfileId || assignment?.userProfileId || assignment?.appProfileId || "",
    profileName: profile?.userProfileName || profile?.appProfileName || profile?.name || "",
    profiles: [],
    loading: false
  };
}

function profileValue(profile, type) {
  return String(profile.id || (type === "user" ? profile.userProfileId : profile.appProfileId) || "");
}

function isPlatformDisabled(platformId, currentRow) {
  return rows.value.some((row) => row.rowId !== currentRow.rowId && row.platformId === platformId && (props.profileType !== "both" || row.type === currentRow.type));
}

async function loadProfiles(row, preserveSelection = false) {
  row.profiles = [];
  if (!row.platformId) return;
  row.loading = true;
  try {
    const endpoint = row.type === "user" ? "getUserProfileList" : "getAppProfileList";
    const { data } = await api.get(`/platforms/${encodeURIComponent(row.platformId)}/${endpoint}`);
    row.profiles = Array.isArray(data) ? data : [];
    if (preserveSelection) {
      const current = row.profiles.find((profile) => profileValue(profile, row.type) === String(row.profileId) || String(row.type === "user" ? profile.userProfileId : profile.appProfileId) === String(row.profileBosId));
      if (current) row.profileId = profileValue(current, row.type);
    }
  } catch (error) {
    notify(getErrorMessage(error));
  } finally {
    row.loading = false;
  }
}

async function changePlatform(row) {
  row.profileId = "";
  row.profileBosId = "";
  row.profileName = "";
  await loadProfiles(row);
  emitAssignments();
}

function changeType(row) {
  row.platformId = "";
  row.profileId = "";
  row.profileBosId = "";
  row.profileName = "";
  row.profiles = [];
  emitAssignments();
}

function emitAssignments() {
  const assignments = rows.value.flatMap((row) => {
    const platform = platforms.value.find((item) => String(item.id || item._id) === String(row.platformId));
    const profile = row.profiles.find((item) => profileValue(item, row.type) === String(row.profileId));
    if (!platform || !profile) return [];
    const bosId = row.type === "user" ? profile.userProfileId : profile.appProfileId;
    if (props.codePayload) return [{ platformId: row.platformId, [row.type === "user" ? "userProfileId" : "appProfileId"]: bosId }];
    if (row.type === "user") return [{
      platformId: row.platformId,
      platformName: platform.name,
      userProfile: props.editing
        ? { userProfileAdminId: profile.id, userProfileBosConfigId: bosId, userProfileName: profile.name }
        : { name: profile.name, userProfileId: bosId }
    }];
    return [{
      platformId: row.platformId,
      platformName: platform.name,
      appProfile: props.editing
        ? { appProfileAdminId: profile.id, appProfileBosConfigId: bosId, appProfileName: profile.name }
        : { name: profile.name, appProfileId: bosId }
    }];
  });
  emit("update:modelValue", assignments);
}

function addRow() {
  rows.value.push(newRow());
}

function removeRow(index) {
  rows.value.splice(index, 1);
  emitAssignments();
}

onMounted(async () => {
  try {
    platforms.value = await fetchCollection(resources.platforms);
    rows.value = (props.modelValue.length ? props.modelValue : [null]).map(newRow);
    await Promise.all(rows.value.map((row) => loadProfiles(row, true)));
    emitAssignments();
  } catch (error) {
    notify(getErrorMessage(error));
  }
});
</script>

<template>
  <section class="profile-assignments" :class="{ mixed: profileType === 'both' }">
    <header class="assignment-header">
      <div><strong>{{ t("Platform access") }}</strong><small>{{ t("One {profile} profile per platform.", { profile: t(profileType === 'app' ? 'application' : profileType === 'user' ? 'User' : 'user or application').toLowerCase() }) }}</small></div>
      <button type="button" class="button secondary" @click="addRow"><AppIcon name="plus" :size="16" /> {{ t("Add") }}</button>
    </header>
    <div class="assignment-rows">
      <div v-for="(row, index) in rows" :key="row.rowId" class="assignment-row">
        <label v-if="profileType === 'both'" class="form-field"><span>{{ t("Profile type") }}</span><select v-model="row.type" @change="changeType(row)"><option value="user">{{ t("User") }}</option><option value="app">{{ t("Application") }}</option></select></label>
        <label class="form-field"><span>{{ t("Platform") }}</span><select v-model="row.platformId" @change="changePlatform(row)"><option value="">{{ t("Select a platform") }}</option><option v-for="platform in platforms" :key="platform.id || platform._id" :value="platform.id || platform._id" :disabled="isPlatformDisabled(platform.id || platform._id, row)">{{ platform.name }}</option></select></label>
        <label class="form-field"><span>{{ t(row.type === 'user' ? 'User profile' : 'Application profile') }}</span><select v-model="row.profileId" :disabled="!row.platformId || row.loading" @change="emitAssignments"><option value="">{{ row.loading ? t('Loading…') : t('Select a profile') }}</option><option v-for="profile in row.profiles" :key="profileValue(profile, row.type)" :value="profileValue(profile, row.type)">{{ profile.name }}</option></select></label>
        <button type="button" class="assignment-remove" :aria-label="t('Remove this assignment')" @click="removeRow(index)"><AppIcon name="trash" :size="17" /></button>
      </div>
      <p v-if="!rows.length" class="assignment-empty">{{ t("No profiles assigned.") }}</p>
    </div>
  </section>
</template>
