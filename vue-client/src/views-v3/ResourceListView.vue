<script setup>
import { computed, onMounted, ref, watch } from "vue";
import { useRouter } from "vue-router";
import AppIcon from "../components/AppIcon.vue";
import ProfileAssignments from "../components/ProfileAssignments.vue";
import { resources } from "../config/resources";
import { api, deleteItem, fetchCollection, getErrorMessage } from "../services/api";
import { askConfirmation, notify } from "../services/ui";
import { locale, t } from "../services/i18n";

const props = defineProps({ resourceKey: { type: String, required: true } });
const router = useRouter();
const items = ref([]);
const loading = ref(true);
const loadError = ref("");
const search = ref("");
const quickCreateOpen = ref(false);
const codeCount = ref(1);
const codeAssignments = ref([]);
const selectedItemIds = ref([]);
const codeAvailabilityFilter = ref("all");
const resource = computed(() => resources[props.resourceKey]);
const isCodeResource = computed(() => props.resourceKey === "codes");
const canBulkDelete = computed(() => Boolean(resource.value.bulkDelete) || !resource.value.readonly);

const filteredItems = computed(() => {
  const term = search.value.toLowerCase().trim();
  return items.value.filter((item) => {
    const matchesSearch = !term || JSON.stringify(item).toLowerCase().includes(term);
    const matchesAvailability = !isCodeResource.value ||
      codeAvailabilityFilter.value === "all" ||
      (codeAvailabilityFilter.value === "available" && item.used === false) ||
      (codeAvailabilityFilter.value === "used" && item.used === true);
    return matchesSearch && matchesAvailability;
  });
});
const displayedItems = computed(() => filteredItems.value);
const visibleSelectableIds = computed(() =>
  displayedItems.value.filter(canSelectItem).map(getSelectionId)
);
const allVisibleItemsSelected = computed(() =>
  visibleSelectableIds.value.length > 0 && visibleSelectableIds.value.every((id) => selectedItemIds.value.includes(id))
);
const someVisibleItemsSelected = computed(() =>
  visibleSelectableIds.value.some((id) => selectedItemIds.value.includes(id))
);
const tableColspan = computed(() =>
  resource.value.columns.length + (resource.value.readonly ? 0 : 1) + (canBulkDelete.value ? 1 : 0)
);

function valueAt(item, key) { return key.split(".").reduce((value, part) => value?.[part], item); }
function getSelectionId(item) {
  const id = isCodeResource.value ? item.code : (item.id || item._id || item.codeId);
  return id === null || id === undefined ? "" : String(id);
}
function canSelectItem(item) {
  return canBulkDelete.value && canDelete(item) && Boolean(getSelectionId(item));
}
function getSelectionLabel(item) {
  return item.name || item.userName || item.event || item.code || getSelectionId(item);
}
function formatValue(value, format) {
  if (format === "blocked") return t(value ? "Blocked" : "Active");
  if (format === "userType") return t(value === "Super User" ? "Admin" : value || "—");
  if (format === "count") return Array.isArray(value) ? value.length : Number(value || 0);
  if (format === "date") {
    if (!value) return t("Never");
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat(locale.value === "fr" ? "fr-FR" : "en-GB", { dateStyle: "medium", timeStyle: "short" }).format(date);
  }
  if (format === "boolean") return t(value ? "Used" : "Available");
  if (format === "status") return t(value || "Active");
  if (format === "list") return Array.isArray(value) && value.length ? value.join(", ") : "—";
  if (value === null || value === undefined || value === "") return "—";
  return typeof value === "object" ? (value.name || value.label || JSON.stringify(value)) : value;
}

async function load() {
  loading.value = true; loadError.value = "";
  try {
    items.value = await fetchCollection(resource.value);
    const availableIds = new Set(items.value.filter(canSelectItem).map(getSelectionId));
    selectedItemIds.value = selectedItemIds.value.filter((id) => availableIds.has(id));
  }
  catch (error) { loadError.value = getErrorMessage(error); items.value = []; }
  finally { loading.value = false; }
}

function toggleItemSelection(id, selected) {
  const next = new Set(selectedItemIds.value);
  if (selected) next.add(id);
  else next.delete(id);
  selectedItemIds.value = [...next];
}
function toggleVisibleItems(selected) {
  const next = new Set(selectedItemIds.value);
  for (const id of visibleSelectableIds.value) {
    if (selected) next.add(id);
    else next.delete(id);
  }
  selectedItemIds.value = [...next];
}
async function createItem() {
  if (props.resourceKey === "codes") {
    quickCreateOpen.value = true;
  }
  else router.push({ name: resource.value.createRoute });
}
function showDetail(item) { if (resource.value.detailRoute) router.push({ name: resource.value.detailRoute, query: { id: item.id || item._id } }); }
function edit(item) { router.push({ name: resource.value.editRoute, query: { id: item.id || item._id } }); }
function canDelete(item) { return props.resourceKey !== "users" || String(item.userName || "").toLowerCase() !== "authadmin"; }
async function remove(item) {
  if (!canDelete(item)) return;
  const id = props.resourceKey === "codes" ? item.code : (item.id || item._id || item.codeId);
  if (!await askConfirmation(t('Delete {resource} “{name}”? This action cannot be undone.', {
    resource: t(resource.value.singular),
    name: item.name || item.userName || item.code || id
  }))) return;
  try { await deleteItem(resource.value, id); notify(t("Item deleted successfully."), "success"); await load(); }
  catch (error) { notify(getErrorMessage(error)); }
}
async function removeSelectedItems() {
  const ids = [...selectedItemIds.value];
  if (!ids.length) return;
  const confirmed = await askConfirmation(
    t("Delete the {count} selected items from {resource}? This action cannot be undone.", {
      count: ids.length,
      resource: t(resource.value.label).toLowerCase()
    }),
    t("Bulk delete")
  );
  if (!confirmed) return;

  try {
    let deletedCount = 0;
    let failedCount = 0;
    if (resource.value.bulkDeleteEndpoint) {
      const payloadKey = resource.value.bulkDeletePayloadKey;
      if (!payloadKey) throw new Error(t("Bulk deletion is not configured for this resource."));
      const { data } = await api.delete(resource.value.bulkDeleteEndpoint, { data: { [payloadKey]: ids } });
      deletedCount = Array.isArray(data) ? data.length : Number(data?.deletedCount ?? ids.length);
      failedCount = Math.max(0, ids.length - deletedCount);
    } else {
      const results = await Promise.allSettled(ids.map((id) => deleteItem(resource.value, id)));
      deletedCount = results.filter((result) => result.status === "fulfilled").length;
      failedCount = results.length - deletedCount;
    }

    selectedItemIds.value = [];
    if (deletedCount) notify(t("{count} selected items deleted.", { count: deletedCount }), "success");
    if (failedCount) notify(t("{count} selected items could not be deleted.", { count: failedCount }), "error");
  } catch (error) {
    notify(getErrorMessage(error));
  } finally {
    await load();
  }
}
async function sync(item) {
  try { await api.post(`/platforms/updatePlatformData/${encodeURIComponent(item.id)}`); notify(t("Synchronization started."), "success"); }
  catch (error) { notify(getErrorMessage(error)); }
}
async function createCode() {
  if (!codeAssignments.value.length || codeCount.value < 1) return;
  const payload = {
    count: Number(codeCount.value),
    profiles: codeAssignments.value
  };
  try {
    await api.post(resource.value.createEndpoint, payload);
    quickCreateOpen.value = false;
    codeAssignments.value = [];
    notify(t("Unique code created."), "success");
    await load();
  }
  catch (error) { notify(getErrorMessage(error)); }
}

watch(() => props.resourceKey, () => {
  selectedItemIds.value = [];
  load();
});
onMounted(load);
</script>

<template>
  <section class="workspace-view list-view">
    <header class="view-header">
      <div><p class="eyebrow">{{ t("ADMINISTRATION") }}</p><h2>{{ t(resource.label) }}</h2><p>{{ t("View and manage the {resource} in your environment.", { resource: t(resource.label).toLowerCase() }) }}</p></div>
      <button v-if="!resource.readonly" class="button primary" @click="createItem"><AppIcon name="plus" :size="17" /> {{ t("Add {resource}", { resource: t(resource.singular) }) }}</button>
    </header>

    <div class="surface-panel">
      <div class="table-toolbar">
        <div class="table-toolbar-filters">
          <label class="table-search"><AppIcon name="search" :size="19" /><input v-model="search" type="search" :placeholder="t(resource.searchPlaceholder)" /></label>
          <label v-if="isCodeResource" class="table-filter">
            <select v-model="codeAvailabilityFilter" :aria-label="t('Filter codes by availability')">
              <option value="all">{{ t("All codes") }}</option>
              <option value="available">{{ t("Available") }}</option>
              <option value="used">{{ t("Unavailable") }}</option>
            </select>
          </label>
        </div>
        <div class="table-toolbar-status">
          <div v-if="canBulkDelete && selectedItemIds.length" class="bulk-selection-actions">
            <span>{{ t("{count} selected", { count: selectedItemIds.length }) }}</span>
            <button type="button" class="button danger" @click="removeSelectedItems"><AppIcon name="trash" :size="16" /> {{ t("Delete selected") }}</button>
          </div>
          <span class="result-count">{{ filteredItems.length === 1 ? t("{count} result", { count: filteredItems.length }) : t("{count} results", { count: filteredItems.length }) }}</span>
        </div>
      </div>
      <div v-if="loadError" class="inline-alert">{{ t("Unable to reach the API.") }} {{ loadError }}</div>
      <div class="table-wrap">
        <table>
          <thead><tr><th v-if="canBulkDelete" class="selection-cell"><input type="checkbox" :aria-label="t('Select all visible items')" :checked="allVisibleItemsSelected" :indeterminate="someVisibleItemsSelected && !allVisibleItemsSelected" @change="toggleVisibleItems($event.target.checked)" /></th><th v-for="column in resource.columns" :key="column.key">{{ t(column.label) }}</th><th v-if="!resource.readonly" class="actions-heading">{{ t("Actions") }}</th></tr></thead>
          <tbody>
            <tr v-if="loading"><td :colspan="tableColspan"><div class="loading-line"></div></td></tr>
            <tr v-else-if="loadError"><td :colspan="tableColspan"><div class="table-empty"><strong>{{ t("The list could not be loaded.") }}</strong></div></td></tr>
            <tr v-else-if="!filteredItems.length"><td :colspan="tableColspan"><div class="table-empty"><span class="empty-icon"><AppIcon :name="resource.icon" :size="24" /></span><strong>{{ t("No items to display") }}</strong><small>{{ isCodeResource && (search || codeAvailabilityFilter !== 'all') ? t('No codes match the current filters.') : search ? t('Try another search.') : t('The list is empty.') }}</small></div></td></tr>
            <tr v-for="item in displayedItems" v-else :key="item.id || item._id || item.code">
              <td v-if="canBulkDelete" class="selection-cell"><input type="checkbox" :aria-label="t('Select item {name}', { name: getSelectionLabel(item) })" :disabled="!canSelectItem(item)" :checked="selectedItemIds.includes(getSelectionId(item))" @change="toggleItemSelection(getSelectionId(item), $event.target.checked)" /></td>
              <td v-for="column in resource.columns" :key="column.key" :class="{ nowrap: column.nowrap }"><span v-if="column.format === 'status' || column.format === 'boolean' || column.format === 'blocked'" class="status-badge" :class="{ blocked: column.format === 'blocked' && valueAt(item, column.key) }"><i></i>{{ formatValue(valueAt(item, column.key), column.format) }}</span><template v-else>{{ formatValue(valueAt(item, column.key), column.format) }}</template></td>
              <td v-if="!resource.readonly" class="row-actions">
                <button v-if="props.resourceKey === 'platforms'" :title="t('Synchronize')" @click="sync(item)"><AppIcon name="sync" :size="17" /></button>
                <button v-if="resource.editRoute" :title="t('Edit')" @click="edit(item)"><AppIcon name="edit" :size="17" /></button>
                <button v-if="canDelete(item)" :title="t('Delete')" @click="remove(item)"><AppIcon name="trash" :size="17" /></button>
                <button v-if="resource.detailRoute" :title="t('View details')" @click="showDetail(item)"><AppIcon name="chevron" :size="17" /></button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <div v-if="quickCreateOpen" class="modal-layer" @click.self="quickCreateOpen = false">
      <form class="modal-card code-modal" @submit.prevent="createCode">
        <div class="modal-icon success"><AppIcon name="key" :size="23" /></div>
        <h2>{{ t("Generate unique codes") }}</h2>
        <p>{{ t("Select the profile that the codes will grant access to.") }}</p>
        <div class="modal-form-grid">
          <label class="form-field"><span>{{ t("Number of codes") }}</span><input v-model.number="codeCount" type="number" min="1" max="100" required /></label>
          <ProfileAssignments v-model="codeAssignments" class="wide" profile-type="both" code-payload />
        </div>
        <div class="modal-actions"><button type="button" class="button secondary" @click="quickCreateOpen = false">{{ t("Cancel") }}</button><button class="button primary" :disabled="!codeAssignments.length">{{ t("Generate") }}</button></div>
      </form>
    </div>
  </section>
</template>
