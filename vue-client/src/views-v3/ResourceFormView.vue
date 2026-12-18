<script setup>
import { computed, onMounted, reactive, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import AppIcon from "../components/AppIcon.vue";
import MultiSelectDropdown from "../components/MultiSelectDropdown.vue";
import ProfileAssignments from "../components/ProfileAssignments.vue";
import { resources } from "../config/resources";
import { api, fetchItem, getErrorMessage, saveItem } from "../services/api";
import { notify, ui } from "../services/ui";
import { locale, t } from "../services/i18n";

const route = useRoute();
const props = defineProps({ resourceKey: { type: String, required: true } });
const router = useRouter();
const form = reactive({});
const loading = ref(false);
const saving = ref(false);
const loadError = ref("");
const assignmentError = ref("");
const serverOptions = ref([]);
const validationErrors = reactive({});
const resource = computed(() => resources[props.resourceKey]);
const editing = computed(() => route.meta.mode === "edit");
const itemId = computed(() => route.query.id);
const requiresProfiles = computed(() => ["users", "applications"].includes(props.resourceKey));
const isHiddenByForm = (field) => Boolean(field.hiddenWhen) && form[field.hiddenWhen.key] === field.hiddenWhen.value;
const hiddenHelps = computed(() => resource.value.fields.filter((field) => field.hiddenHelp && isHiddenByForm(field)).map((field) => field.hiddenHelp));
const optionValue = (option) => (option && typeof option === "object" ? option.value : option);
const optionLabel = (option) => (option && typeof option === "object" ? option.label : option);
const visibleFields = computed(() => resource.value.fields.filter((field) =>
  !isHiddenByForm(field) &&
  !(editing.value && field.createOnly) &&
  (!field.authenticationMethods || field.authenticationMethods.includes(form.authentication_method))
));

// a field shown again (an administrator who becomes a simple user) starts empty: the profiles
// given automatically to the administrator are not choices to keep
watch(() => resource.value.fields.filter((field) => field.hiddenWhen).map((field) => isHiddenByForm(field)), (hidden, wasHidden) => {
  resource.value.fields.filter((field) => field.hiddenWhen).forEach((field, index) => {
    if (wasHidden?.[index] && !hidden[index]) form[field.key] = field.type === "profileAssignments" || field.multiple ? [] : "";
  });
});
watch(() => form.platformList?.length, (count) => {
  if (count) assignmentError.value = "";
});
watch(locale, () => {
  if (Object.keys(validationErrors).length) validateForm();
  if (assignmentError.value) assignmentError.value = t("Assign at least one profile to a platform.");
});

function validateField(field) {
  const value = form[field.key];
  const empty = value == null || (typeof value === "string" && !value.trim()) || (Array.isArray(value) && value.length === 0);
  if (field.required && empty) return t("{field} is required.", { field: t(field.label) });
  if (empty) return "";
  if (field.multiple && !Array.isArray(value)) return t('Select one or more values for "{field}".', { field: t(field.label) });

  if (typeof value === "string") {
    const normalized = value.trim();
    if (field.minLength && normalized.length < field.minLength) return t("{field} must be at least {count} characters long.", { field: t(field.label), count: field.minLength });
    if (field.maxLength && normalized.length > field.maxLength) return t("{field} cannot exceed {count} characters.", { field: t(field.label), count: field.maxLength });
    if (field.key === "userName" && normalized.toLowerCase() === "authadmin") return t("This username is reserved.");
    if (field.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) return t("Enter a valid email address.");
    if (field.type === "tel" && !/^[0-9+().\s-]{6,32}$/.test(normalized)) return t("Enter a valid phone number between 6 and 32 characters.");
    if (field.type === "url") {
      try {
        const platformApiUrl = props.resourceKey === "platforms" && field.key === "url";
        const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(normalized);
        if (platformApiUrl && hasScheme && !/^https?:\/\//i.test(normalized)) return t("The API URL must use HTTP or HTTPS.");
        const parsed = new URL(platformApiUrl && !hasScheme ? `https://${normalized}` : normalized);
        if (!parsed.hostname || parsed.username || parsed.password || (platformApiUrl && !["http:", "https:"].includes(parsed.protocol))) {
          return t("Enter a valid URL.");
        }
      } catch {
        return t("Enter a valid URL.");
      }
    }
  }
  return "";
}

function validateForm() {
  Object.keys(validationErrors).forEach((key) => delete validationErrors[key]);
  let valid = true;
  for (const field of visibleFields.value) {
    const message = validateField(field);
    if (!message) continue;
    validationErrors[field.key] = message;
    valid = false;
  }
  return valid;
}

function clearFieldError(key) {
  delete validationErrors[key];
}

function normalizeFormValue(field, value) {
  if (field.multiple && !Array.isArray(value)) {
    return typeof value === "string" && value.trim()
      ? value.split(",").map((item) => item.trim()).filter(Boolean)
      : [];
  }
  if (field.key === "scopes" && Array.isArray(value)) return value.join(" ");
  return value;
}

function fillFormFromItem(item) {
  resource.value.fields.forEach((field) => {
    if (Object.prototype.hasOwnProperty.call(item, field.key)) {
      form[field.key] = normalizeFormValue(field, item[field.key]);
    } else if (Object.prototype.hasOwnProperty.call(item.authentication_info || {}, field.key)) {
      form[field.key] = normalizeFormValue(field, item.authentication_info[field.key]);
    }
  });
}

async function loadPlatformForm() {
  const requests = [api.get(resources.servers.endpoint)];
  if (editing.value) {
    if (typeof itemId.value !== "string" || !itemId.value.trim()) {
      throw new Error(t("The ID of the item to edit is missing."));
    }
    requests.push(
      fetchItem(resource.value, itemId.value),
      api.get(`/platforms/${encodeURIComponent(itemId.value)}/loginServers`)
    );
  }

  const [serversResponse, item, linkedServersResponse] = await Promise.all(requests);
  const servers = Array.isArray(serversResponse.data) ? serversResponse.data : [];
  serverOptions.value = servers
    .filter((server) => server?.id)
    .map((server) => ({ value: String(server.id), label: String(server.name || server.id) }));
  const localServer = servers.find((server) => server?.type === "INTERNAL_SERVER" || server?.authentication_method === "local");

  if (editing.value) {
    fillFormFromItem(item);
    const linkedServers = Array.isArray(linkedServersResponse.data) ? linkedServersResponse.data : [];
    form.loginServerIds = linkedServers.filter((server) => server?.id).map((server) => String(server.id));
    if (!form.loginServerIds.length && localServer?.id) form.loginServerIds = [String(localServer.id)];
    return;
  }

  form.loginServerIds = localServer?.id ? [String(localServer.id)] : [];
}

function normalizedPayload() {
  // API detail responses contain generated and operational properties (id,
  // tokens, status, timestamps…). Only declared form fields may be written.
  const payload = Object.fromEntries(visibleFields.value
    .filter((field) => field.submit !== false)
    .map((field) => [field.key, form[field.key]]));
  if (props.resourceKey === "servers") {
    return {
      name: form.name,
      authentication_method: form.authentication_method,
      authentication_info: Object.fromEntries(visibleFields.value
        .filter((field) => field.authenticationMethods)
        .map((field) => [field.key, form[field.key]]))
    };
  }
  if (["applications", "platforms"].includes(props.resourceKey) && typeof payload.grant_types === "string") payload.grant_types = payload.grant_types.split(",").map((item) => item.trim()).filter(Boolean);
  return payload;
}

async function submit() {
  if (saving.value || loading.value || loadError.value) return;
  if (editing.value && (typeof itemId.value !== "string" || !itemId.value.trim())) {
    loadError.value = t("The ID of the item to edit is missing.");
    return;
  }
  if (!validateForm()) return;
  if (requiresProfiles.value && visibleFields.value.some((field) => field.key === "platformList") && !form.platformList?.length) {
    assignmentError.value = t("Assign at least one profile to a platform.");
    return;
  }
  const payload = normalizedPayload();
  if (["applications", "platforms"].includes(props.resourceKey) && !payload.grant_types.length) {
    notify(t("Select at least one authorization grant type."));
    return;
  }
  saving.value = true;
  try {
    const data = await saveItem(resource.value, payload, editing.value ? itemId.value : null);
    const credentials = Object.entries({
      [t("Username")]: data?.userName,
      [t("Temporary password")]: data?.initialPassword,
      [t("Client ID")]: data?.clientId,
      [t("Client Secret")]: data?.clientSecret
    }).filter(([, value]) => value).map(([label, value]) => ({ label, value }));
    if (credentials.length) ui.credentials = { title: t("Credentials created"), items: credentials };
    const message = t("{resource} {action} successfully.", {
      resource: `${t(resource.value.singular)[0].toUpperCase()}${t(resource.value.singular).slice(1)}`,
      action: t(editing.value ? "updated" : "created")
    });
    notify(message, "success");
    router.push({ name: ({ users: "Users", applications: "Applications", platforms: "Platforms", servers: "Servers" })[props.resourceKey] });
  } catch (error) { notify(getErrorMessage(error)); }
  finally { saving.value = false; }
}

onMounted(async () => {
  resource.value.fields.forEach((field) => { form[field.key] = field.type === "profileAssignments" || field.multiple ? [] : field.type === "checkbox" ? Boolean(field.defaultValue) : field.type === "select" ? field.defaultValue ?? optionValue(field.options?.[0]) ?? "" : ""; });
  if (props.resourceKey === "platforms") {
    loading.value = true;
    try {
      await loadPlatformForm();
    } catch (error) {
      loadError.value = getErrorMessage(error);
      notify(loadError.value);
    } finally {
      loading.value = false;
    }
    return;
  }
  if (!editing.value) return;
  if (typeof itemId.value !== "string" || !itemId.value.trim()) {
    loadError.value = t("The ID of the item to edit is missing.");
    return;
  }
  loading.value = true;
  try {
    const item = await fetchItem(resource.value, itemId.value);
    fillFormFromItem(item);
  } catch (error) {
    loadError.value = getErrorMessage(error);
    notify(loadError.value);
  }
  finally { loading.value = false; }
});
</script>

<template>
  <section class="workspace-view form-view">
    <button class="back-link" @click="router.back()"><AppIcon name="arrowLeft" :size="17" /> {{ t("Back") }}</button>
    <header class="view-header compact"><div><p class="eyebrow">{{ t(resource.label).toUpperCase() }}</p><h2>{{ t(editing ? 'Edit' : 'Add') }} {{ t(resource.singular) }}</h2><p>{{ t(editing ? 'Update the information below.' : 'Enter the information needed to create this item.') }}</p></div></header>
    <form class="surface-panel form-panel" novalidate @submit.prevent="submit">
      <div v-if="loading" class="form-loading"><div class="loading-line"></div></div>
      <div v-else-if="loadError" class="inline-alert" role="alert">{{ t("Unable to load the item for editing.") }} {{ loadError }}</div>
      <div v-else class="form-grid">
        <template v-for="field in visibleFields" :key="field.key">
          <template v-if="field.type === 'profileAssignments'">
            <ProfileAssignments v-model="form[field.key]" class="wide" :profile-type="field.profileType" :editing="editing" />
            <p v-if="assignmentError" class="inline-alert wide" role="alert">{{ assignmentError }}</p>
          </template>
          <div v-else-if="field.multiple" class="form-field" :class="{ wide: field.wide }">
            <span>{{ t(field.label) }} <em v-if="field.required">*</em></span>
            <MultiSelectDropdown v-model="form[field.key]" :options="field.key === 'loginServerIds' ? serverOptions : field.options" :label="field.label" :aria-invalid="Boolean(validationErrors[field.key])" @update:model-value="clearFieldError(field.key)" />
            <small v-if="validationErrors[field.key]" class="field-error" role="alert">{{ validationErrors[field.key] }}</small>
            <small class="field-help">{{ t(field.help || "Select one or more types.") }}</small>
          </div>
          <div v-else-if="field.type === 'checkbox'" class="form-field form-check" :class="{ wide: field.wide }">
            <label><input v-model="form[field.key]" type="checkbox" /><span>{{ t(editing && field.editLabel || field.label) }}</span></label>
            <small v-if="editing && field.editHelp || field.help" class="field-help">{{ t(editing && field.editHelp || field.help) }}</small>
          </div>
          <label v-else class="form-field" :class="{ wide: field.wide }">
            <span>{{ t(field.label) }} <em v-if="field.required">*</em></span>
            <textarea v-if="field.type === 'textarea'" v-model="form[field.key]" rows="5" :required="field.required" :maxlength="field.maxLength" :aria-invalid="Boolean(validationErrors[field.key])" @input="clearFieldError(field.key)"></textarea>
            <select v-else-if="field.type === 'select'" v-model="form[field.key]" :required="field.required" :aria-invalid="Boolean(validationErrors[field.key])" @change="clearFieldError(field.key)"><option v-if="field.defaultValue === ''" value="" disabled>{{ t("Select…") }}</option><option v-for="option in field.options" :key="optionValue(option)" :value="optionValue(option)">{{ t(optionLabel(option)) }}</option></select>
            <input v-else v-model="form[field.key]" :type="field.type || 'text'" :placeholder="field.placeholder ? t(field.placeholder) : undefined" :required="field.required" :minlength="field.minLength" :maxlength="field.maxLength" :aria-invalid="Boolean(validationErrors[field.key])" :readonly="editing && field.readonlyOnEdit" @input="clearFieldError(field.key)" />
            <small v-if="validationErrors[field.key]" class="field-error" role="alert">{{ validationErrors[field.key] }}</small>
            <small v-if="field.help" class="field-help">{{ t(field.help) }}</small>
          </label>
        </template>
        <p v-for="help in hiddenHelps" :key="help" class="form-note wide"><AppIcon name="info" :size="18" /><span>{{ t(help) }}</span></p>
      </div>
      <div v-if="!loadError" class="form-note"><AppIcon name="check" :size="18" /><span>{{ t("Fields marked with an asterisk are required. Generated secrets are shown only once.") }}</span></div>
      <div class="form-actions"><button type="button" class="button secondary" @click="router.back()">{{ t("Cancel") }}</button><button class="button primary" :disabled="saving || loading || Boolean(loadError)">{{ saving ? t("Saving…") : editing ? t("Save changes") : t("Create {resource}", { resource: t(resource.singular) }) }}</button></div>
    </form>
  </section>
</template>
