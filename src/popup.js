const $ = (id) => document.getElementById(id);

function send(type, payload = {}) {
  return chrome.runtime.sendMessage({ type, ...payload });
}

/** Show long emails as d6..d79@res.craigslist.org (full value still copied). */
function formatEmailDisplay(email) {
  const value = String(email || "").trim();
  const at = value.indexOf("@");
  if (at <= 0) return value;
  const local = value.slice(0, at);
  const domain = value.slice(at + 1);
  if (local.length <= 5) return value;
  return `${local.slice(0, 2)}..${local.slice(-3)}@${domain}`;
}

function formatEmailsDisplay(emails) {
  return (emails || []).map(formatEmailDisplay).join(", ");
}

function formatTime(ts) {
  if (!ts) return "";
  try {
    return new Date(ts).toLocaleString();
  } catch {
    return "";
  }
}

function renderUnread(state) {
  const list = $("unreadList");
  const empty = $("empty");
  list.innerHTML = "";

  const items = (state.unread || []).filter((item) => !item.read);
  empty.hidden = items.length > 0;

  for (const item of items) {
    const li = document.createElement("li");
    const a = document.createElement("a");
    a.href = "#";
    a.innerHTML = `<div class="title"></div><div class="when"></div>`;
    a.querySelector(".title").textContent = item.title || "Craigslist post";
    a.querySelector(".when").textContent = formatTime(item.foundAt);
    a.addEventListener("click", async (e) => {
      e.preventDefault();
      const res = await send("OPEN_POST", { id: item.id });
      if (res && res.state) renderUnread(res.state);
    });
    li.appendChild(a);
    list.appendChild(li);
  }
}

function renderMeta(settings, state) {
  const parts = [];
  if (state.lastCheckAt) parts.push(`Last check: ${formatTime(state.lastCheckAt)}`);
  if (state.lastError) parts.push(`Error: ${state.lastError}`);
  const unreadCount = (state.unread || []).filter((u) => !u.read).length;
  parts.push(`${unreadCount} unread`);
  $("meta").textContent = parts.join(" · ");
  $("meta").classList.toggle("error", !!state.lastError);
}

async function loadDashboard() {
  const res = await send("GET_DASHBOARD");
  if (!res || !res.ok) {
    $("meta").textContent = (res && res.error) || "Failed to load.";
    return;
  }
  const { settings, state } = res;
  $("searchUrl").value = settings.searchUrl || "";
  $("pollMinutes").value = settings.pollMinutes || 5;
  $("enabled").checked = !!settings.enabled;
  $("notificationsEnabled").checked = !!settings.notificationsEnabled;
  renderUnread(state);
  renderMeta(settings, state);
}

$("saveBtn").addEventListener("click", async () => {
  const settings = {
    searchUrl: $("searchUrl").value.trim(),
    pollMinutes: Number($("pollMinutes").value) || 5,
    enabled: $("enabled").checked,
    notificationsEnabled: $("notificationsEnabled").checked,
  };
  const res = await send("SAVE_SETTINGS", { settings });
  if (!res || !res.ok) {
    $("meta").textContent = (res && res.error) || "Save failed.";
    return;
  }
  $("meta").textContent = "Saved. Checking…";
  const check = await send("CHECK_NOW");
  if (check && check.state) {
    renderUnread(check.state);
    renderMeta(settings, check.state);
  } else {
    await loadDashboard();
  }
});

$("checkBtn").addEventListener("click", async () => {
  $("checkBtn").disabled = true;
  $("meta").textContent = "Checking…";
  try {
    const res = await send("CHECK_NOW");
    if (res && res.state) {
      const dash = await send("GET_DASHBOARD");
      renderUnread(res.state);
      renderMeta(dash.settings || {}, res.state);
      const n = res.result && res.result.newCount;
      if (typeof n === "number") {
        $("meta").textContent =
          (n === 0
            ? "No new posts."
            : `${n} new post${n === 1 ? "" : "s"}.`) +
          ($("meta").textContent ? "" : "");
      }
      await loadDashboard();
    } else {
      $("meta").textContent = (res && res.error) || "Check failed.";
    }
  } finally {
    $("checkBtn").disabled = false;
  }
});

$("markAllBtn").addEventListener("click", async () => {
  const res = await send("MARK_ALL_READ");
  if (res && res.state) {
    renderUnread(res.state);
    await loadDashboard();
  }
});

$("clearBtn").addEventListener("click", async () => {
  const res = await send("CLEAR_UNREAD");
  if (res && res.state) {
    renderUnread(res.state);
    await loadDashboard();
  }
});

// Keep poster-info helper for the open listing tab
function isCraigslistUrl(url) {
  try {
    return /(^|\.)craigslist\.org$/i.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

async function ensureContentScript(tabId) {
  try {
    await chrome.tabs.sendMessage(tabId, { type: "PING" });
  } catch {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["content.js"],
    });
  }
}

$("extractBtn").addEventListener("click", async () => {
  $("extractBtn").disabled = true;
  $("status").textContent = "Working…";
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !tab.url || !isCraigslistUrl(tab.url)) {
      throw new Error("Open a Craigslist post tab first.");
    }
    await ensureContentScript(tab.id);
    const response = await chrome.tabs.sendMessage(tab.id, {
      type: "EXTRACT_POSTER_INFO",
    });
    if (!response?.ok) throw new Error(response?.error || "Extract failed.");
    $("posterBox").hidden = false;
    $("phones").textContent = response.data.phones?.length
      ? response.data.phones.join(", ")
      : "Not found";
    $("emails").textContent = response.data.emails?.length
      ? formatEmailsDisplay(response.data.emails)
      : "Not found";
    if (response.data.emails?.length) {
      $("emails").title = response.data.emails.join(", ");
    } else {
      $("emails").removeAttribute("title");
    }
    const copyText =
      (response.data.phones || []).join("\n") ||
      (response.data.emails || []).join("\n");
    $("copyBtn").disabled = !copyText;
    $("copyBtn").dataset.text = copyText;
    $("status").textContent = "Done.";
  } catch (err) {
    $("status").textContent = err.message || String(err);
  } finally {
    $("extractBtn").disabled = false;
  }
});

$("copyBtn").addEventListener("click", async () => {
  const text = $("copyBtn").dataset.text || "";
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    $("status").textContent = "Copied.";
  } catch {
    $("status").textContent = "Copy failed.";
  }
});

loadDashboard();
