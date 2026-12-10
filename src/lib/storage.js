const DEFAULT_SETTINGS = {
  searchUrl: "",
  pollMinutes: 5,
  notificationsEnabled: true,
  enabled: true,
};

export async function getSettings() {
  const data = await chrome.storage.local.get({
    settings: DEFAULT_SETTINGS,
  });
  return { ...DEFAULT_SETTINGS, ...(data.settings || {}) };
}

export async function saveSettings(partial) {
  const current = await getSettings();
  const settings = { ...current, ...partial };
  await chrome.storage.local.set({ settings });
  return settings;
}

export async function getState() {
  const data = await chrome.storage.local.get({
    seenIds: [],
    unread: [],
    lastCheckAt: null,
    lastError: null,
  });
  return {
    seenIds: data.seenIds || [],
    unread: data.unread || [],
    lastCheckAt: data.lastCheckAt || null,
    lastError: data.lastError || null,
  };
}

export async function setState(partial) {
  const current = await getState();
  const next = { ...current, ...partial };
  await chrome.storage.local.set(next);
  return next;
}

export async function updateBadge(count) {
  const text = count > 0 ? String(Math.min(count, 99)) : "";
  await chrome.action.setBadgeText({ text });
  await chrome.action.setBadgeBackgroundColor({ color: "#0f766e" });
}
