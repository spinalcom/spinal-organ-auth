<script setup>
const props = defineProps({ name: { type: String, default: "circle" }, size: { type: [Number, String], default: 20 } });
const paths = {
  menu: ["M4 6h16M4 12h16M4 18h16"],
  building: ["M4 21V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16M8 7h2M8 11h2M8 15h2M14 7h2M14 11h2M14 15h2M2 21h20"],
  users: ["M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2", "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8", "M22 21v-2a4 4 0 0 0-3-3.87", "M16 3.13a4 4 0 0 1 0 7.75"],
  profile: ["M20 21a8 8 0 0 0-16 0", "M12 13a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z"],
  apps: ["M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"],
  server: ["M4 4h16v6H4zM4 14h16v6H4z", "M8 7h.01M8 17h.01"],
  key: ["M21 2l-2 2m-7.6 7.6a5 5 0 1 1-7.07 7.07 5 5 0 0 1 7.07-7.07ZM12 12l3 3 6-6-3-3"],
  history: ["M3 12a9 9 0 1 0 3-6.7L3 8", "M3 3v5h5", "M12 7v5l3 2"],
  search: ["M21 21l-4.35-4.35", "M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0"],
  mail: ["M3 5h18v14H3z", "m3 7 9 6 9-6"],
  phone: ["M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.12 4.2 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72l.38 2.72a2 2 0 0 1-.57 1.7L7.65 9.41a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 1.7-.57l2.72.38a2 2 0 0 1 1.66 1.97Z"],
  info: ["M12 16v-4", "M12 8h.01", "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z"],
  link: ["M10 13a5 5 0 0 0 7.07 0l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71", "M14 11a5 5 0 0 0-7.07 0l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"],
  plus: ["M12 5v14M5 12h14"],
  chevron: ["M9 18l6-6-6-6"],
  down: ["m6 9 6 6 6-6"],
  bell: ["M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"],
  help: ["M9.1 9a3 3 0 1 1 5.83 1c0 2-3 2-3 4", "M12 18h.01"],
  close: ["M18 6 6 18M6 6l12 12"],
  edit: ["M12 20h9", "M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"],
  trash: ["M3 6h18M8 6V4h8v2M19 6l-1 15H6L5 6M10 11v5M14 11v5"],
  sync: ["M20 6v5h-5M4 18v-5h5", "M6.1 9a7 7 0 0 1 11.6-2.6L20 11M4 13l2.3 4.5A7 7 0 0 0 18 15"],
  arrowLeft: ["M19 12H5M12 19l-7-7 7-7"],
  logout: ["M10 17l5-5-5-5M15 12H3M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"],
  eye: ["M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z", "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6"],
  check: ["m5 12 4 4L19 6"],
  lock: ["M7 11V7a5 5 0 0 1 10 0v4", "M5 11h14v10H5Z"],
  unlock: ["M7 11V7a5 5 0 0 1 9.9-1", "M5 11h14v10H5Z"],
  circle: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18"]
};
</script>

<template>
  <svg :width="size" :height="size" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path v-for="path in (paths[props.name] || paths.circle)" :key="path" :d="path" />
  </svg>
</template>
