import {
  getSettings,
  saveSettings,
  getState,
  setState,
  updateBadge,
} from "./lib/storage.js";
import { parseSearchHtml } from "./lib/parseSearch.js";

const ALARM_NAME = "cl-check";
const NOTIFY_PREFIX = "cl-post:";

async function scheduleAlarm() {
  const settings = await getSettings();
  const minutes = Math.max(1, Number(settings.pollMinutes) || 5);
  await chrome.alarms.clear(ALARM_NAME);
  if (!settings.enabled || !settings.searchUrl) return;
  await chrome.alarms.create(ALARM_NAME, {
    periodInMinutes: minutes,
    delayInMinutes: 0.1,
  });
}

async function fetchListings(searchUrl) {
  const response = await fetch(searchUrl, {
    credentials: "include",
    headers: {
      Accept: "text/html,application/xhtml+xml",
    },
  });
  if (!response.ok) {
    throw new Error(`Search fetch failed: HTTP ${response.status}`);
  }
  const html = await response.text();
  return parseSearchHtml(html, searchUrl);
}

async function notifyNewPosts(posts) {
  const settings = await getSettings();
  if (!settings.notificationsEnabled) return;

  // Chrome allows a burst; keep it small.
  for (const post of posts.slice(0, 3)) {
    await chrome.notifications.create(`${NOTIFY_PREFIX}${post.id}`, {
      type: "basic",
      iconUrl: "icons/icon128.png",
      title: "New Craigslist post",
      message: post.title,
      priority: 2,
      requireInteraction: false,
    });
  }

  if (posts.length > 3) {
    await chrome.notifications.create(`${NOTIFY_PREFIX}more`, {
      type: "basic",
      iconUrl: "icons/icon128.png",
      title: "Craigslist Alerts",
      message: `${posts.length - 3} more new posts. Open the extension to see all.`,
      priority: 1,
    });
  }
}

export async function checkForNewPosts({ force = false } = {}) {
  const settings = await getSettings();
  if (!force && !settings.enabled) {
    return { ok: true, newCount: 0, skipped: true };
  }
  if (!settings.searchUrl) {
    await setState({ lastError: "Set a Craigslist search URL first." });
    return { ok: false, error: "missing searchUrl" };
  }

  try {
    const listings = await fetchListings(settings.searchUrl.trim());
    const state = await getState();
    const seen = new Set(state.seenIds || []);
    const isFirstRun = seen.size === 0;

    const fresh = listings.filter((item) => !seen.has(item.id));

    // First successful poll only seeds "seen" so you are not flooded with old posts.
    if (isFirstRun) {
      const seeded = listings.map((item) => item.id);
      await setState({
        seenIds: seeded.slice(0, 2000),
        lastCheckAt: Date.now(),
        lastError: null,
      });
      await updateBadge((await getState()).unread.length);
      return { ok: true, newCount: 0, seeded: seeded.length };
    }

    for (const item of fresh) seen.add(item.id);

    const unreadMap = new Map(
      (state.unread || []).map((item) => [item.id, item])
    );
    for (const item of fresh) {
      unreadMap.set(item.id, {
        ...item,
        foundAt: Date.now(),
        read: false,
      });
    }

    const unread = [...unreadMap.values()]
      .sort((a, b) => (b.foundAt || 0) - (a.foundAt || 0))
      .slice(0, 200);

    await setState({
      seenIds: [...seen].slice(-2000),
      unread,
      lastCheckAt: Date.now(),
      lastError: null,
    });
    await updateBadge(unread.filter((u) => !u.read).length);

    if (fresh.length) {
      await notifyNewPosts(fresh);
    }

    return { ok: true, newCount: fresh.length, total: listings.length };
  } catch (err) {
    const message = err && err.message ? err.message : String(err);
    await setState({ lastError: message, lastCheckAt: Date.now() });
    return { ok: false, error: message };
  }
}

async function openPostById(postId) {
  const state = await getState();
  const post = (state.unread || []).find((item) => item.id === postId);
  if (!post) return;

  await chrome.tabs.create({ url: post.url, active: true });

  const unread = (state.unread || []).map((item) =>
    item.id === postId ? { ...item, read: true } : item
  );
  await setState({ unread });
  await updateBadge(unread.filter((u) => !u.read).length);
}

chrome.runtime.onInstalled.addListener(async () => {
  await scheduleAlarm();
});

chrome.runtime.onStartup.addListener(async () => {
  await scheduleAlarm();
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== ALARM_NAME) return;
  await checkForNewPosts();
});

chrome.notifications.onClicked.addListener(async (notificationId) => {
  if (!notificationId.startsWith(NOTIFY_PREFIX)) return;
  const postId = notificationId.slice(NOTIFY_PREFIX.length);
  if (postId === "more") {
    // Just focus any existing popup-less UX: open Craigslist search
    const settings = await getSettings();
    if (settings.searchUrl) {
      await chrome.tabs.create({ url: settings.searchUrl, active: true });
    }
  } else {
    await openPostById(postId);
  }
  await chrome.notifications.clear(notificationId);
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    if (!msg || !msg.type) return;

    if (msg.type === "GET_DASHBOARD") {
      const [settings, state] = await Promise.all([getSettings(), getState()]);
      sendResponse({ ok: true, settings, state });
      return;
    }

    if (msg.type === "SAVE_SETTINGS") {
      const settings = await saveSettings(msg.settings || {});
      await scheduleAlarm();
      sendResponse({ ok: true, settings });
      return;
    }

    if (msg.type === "CHECK_NOW") {
      const result = await checkForNewPosts({ force: true });
      const state = await getState();
      sendResponse({ ok: true, result, state });
      return;
    }

    if (msg.type === "OPEN_POST") {
      await openPostById(msg.id);
      const state = await getState();
      sendResponse({ ok: true, state });
      return;
    }

    if (msg.type === "MARK_READ") {
      const state = await getState();
      const unread = (state.unread || []).map((item) =>
        item.id === msg.id ? { ...item, read: true } : item
      );
      await setState({ unread });
      await updateBadge(unread.filter((u) => !u.read).length);
      sendResponse({ ok: true, state: await getState() });
      return;
    }

    if (msg.type === "MARK_ALL_READ") {
      const state = await getState();
      const unread = (state.unread || []).map((item) => ({
        ...item,
        read: true,
      }));
      await setState({ unread });
      await updateBadge(0);
      sendResponse({ ok: true, state: await getState() });
      return;
    }

    if (msg.type === "CLEAR_UNREAD") {
      await setState({ unread: [] });
      await updateBadge(0);
      sendResponse({ ok: true, state: await getState() });
      return;
    }
  })().catch((err) => {
    sendResponse({
      ok: false,
      error: err && err.message ? err.message : String(err),
    });
  });
  return true;
});
