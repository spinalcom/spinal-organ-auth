import { reactive } from "vue";

export const ui = reactive({
  sidebarOpen: false,
  sidebarCollapsed: false,
  toast: null,
  confirm: null,
  credentials: null
});

export function toggleSidebar() {
  if (window.matchMedia("(max-width: 1000px)").matches) {
    ui.sidebarOpen = !ui.sidebarOpen;
    return;
  }

  ui.sidebarCollapsed = !ui.sidebarCollapsed;
}

let toastTimer;
export function notify(message, type = "error") {
  clearTimeout(toastTimer);
  ui.toast = { message, type };
  toastTimer = setTimeout(() => (ui.toast = null), 4000);
}

export function askConfirmation(message, title = "Confirmation") {
  return new Promise((resolve) => {
    ui.confirm = { message, title, resolve };
  });
}

export function resolveConfirmation(value) {
  const callback = ui.confirm?.resolve;
  ui.confirm = null;
  callback?.(value);
}
