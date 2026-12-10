(() => {
  const PHONE_RE =
    /(?<!\d)(?:\+?1[\s\-.]?)?(?:\(?\d{3}\)?[\s\-.]?)\d{3}[\s\-.]?\d{4}(?!\d)/g;
  const EMAIL_RE = /[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/g;

  function cleanEmail(raw) {
    const m = String(raw || "").match(
      /[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/
    );
    return m ? m[0] : "";
  }

  function unique(items) {
    const seen = new Set();
    const out = [];
    for (const item of items) {
      let value = String(item || "").trim();
      if (value.includes("@")) {
        value = cleanEmail(value);
        if (!value) continue;
      }
      const key = value.includes("@")
        ? value.toLowerCase()
        : value.replace(/\D/g, "");
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(value);
    }
    return out;
  }

  function filterPhones(phones, postId) {
    const pid = (postId || "").replace(/\D/g, "");
    return unique(
      phones.filter((p) => {
        const digits = p.replace(/\D/g, "");
        if (digits.length < 10) return false;
        if (pid && digits === pid) return false;
        return true;
      })
    );
  }

  function textOf(sel) {
    const el = document.querySelector(sel);
    return el ? el.textContent.replace(/\s+/g, " ").trim() : null;
  }

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  async function clickFirst(selectors) {
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (!el) continue;
      try {
        el.click();
        return sel;
      } catch (_) {
        /* try next */
      }
    }
    return null;
  }

  function getPostId() {
    const infos = [...document.querySelectorAll(".postinginfos .postinginfo")];
    for (const info of infos) {
      const m = info.textContent.match(/post id:\s*(\d+)/i);
      if (m) return m[1];
    }
    const body = document.body.innerText;
    const m2 = body.match(/post id:\s*(\d+)/i);
    return m2 ? m2[1] : null;
  }

  function scrapeBasic() {
    let title =
      textOf("#titletextonly") ||
      textOf("h1.postingtitle") ||
      document.title ||
      null;
    if (title && /craigslist/i.test(title) && title.includes(" - ")) {
      title = title.split(" - ")[0].trim();
    }

    const price = textOf(".price");
    let postLocation =
      textOf(".postingtitlesmall") ||
      textOf("span.postingtitletext small");
    const bodyEl = document.querySelector("#postingbody");
    const body = bodyEl
      ? bodyEl.innerText.replace(/\u00a0/g, " ").trim()
      : null;

    if (!postLocation && body) {
      const m = body.match(/([A-Za-z .'-]+,\s*[A-Z]{2}\s*\d{5}(?:-\d{4})?)/);
      if (m) postLocation = m[1].trim();
    }

    const postedEl = document.querySelector("time.date.timeago, time");
    const posted =
      (postedEl && (postedEl.getAttribute("datetime") || postedEl.textContent.trim())) ||
      null;

    const postId = getPostId();
    const phonesInBody = filterPhones(
      body ? body.match(PHONE_RE) || [] : [],
      postId
    );
    const emailsInBody = unique(body ? body.match(EMAIL_RE) || [] : []);

    return {
      url: window.location.href,
      title,
      price,
      location: postLocation,
      posted,
      postId,
      body,
      phonesInBody,
      emailsInBody,
    };
  }

  function collectRevealed(postId) {
    const chunks = [];
    const selectors = [
      ".reply-info",
      ".reply-options",
      ".replycontent",
      "#reply_wrapper",
      ".reply-flap",
      ".reply-button-row",
      ".phone",
      "a[href^='tel:']",
      "a[href^='mailto:']",
      "input[type='email']",
      "input[readonly]",
    ];
    for (const sel of selectors) {
      document.querySelectorAll(sel).forEach((node) => {
        const t = (node.innerText || node.textContent || node.value || "").trim();
        if (t) chunks.push(t);
        if (node.tagName === "A") {
          const href = node.getAttribute("href") || "";
          if (href.startsWith("tel:")) chunks.push(href.slice(4));
          if (href.startsWith("mailto:"))
            chunks.push(href.slice(7).split("?")[0]);
        }
        if (node.tagName === "INPUT" && node.value) {
          chunks.push(String(node.value));
        }
      });
    }
    // Also scan visible reply UI text for emails/phones
    const replyRoot =
      document.querySelector(".reply-info, .reply-options, .reply-flap") ||
      document.body;
    chunks.push((replyRoot.innerText || "").slice(0, 5000));

    const blob = chunks.join("\n");
    return {
      rawContactText: blob || null,
      phones: filterPhones(blob.match(PHONE_RE) || [], postId),
      emails: unique(blob.match(EMAIL_RE) || []),
    };
  }

  async function revealContact(postId) {
    // Drop stuck loading curtain if present
    const curtain = document.getElementById("curtain");
    if (curtain) curtain.remove();
    document.body.classList.remove("show-curtain", "opaque", "loading");

    await clickFirst([
      "a.show-contact",
      "button.reply-button",
      "button.reply-button.js-only",
    ]);
    await sleep(1200);

    const clickByText = (words) => {
      const nodes = [
        ...document.querySelectorAll("button, a, [role='button']"),
      ];
      for (const node of nodes) {
        const t = (node.innerText || node.textContent || "").trim().toLowerCase();
        if (words.some((w) => t === w || t.includes(w))) {
          node.click();
          return true;
        }
      }
      return false;
    };

    clickByText(["call", "show phone", "phone", "show email", "email"]);

    let best = { phones: [], emails: [], rawContactText: null };
    for (let i = 0; i < 20; i++) {
      const found = collectRevealed(postId);
      if (found.phones.length || found.emails.length) {
        best = found;
        break;
      }
      clickByText(["call", "show phone", "phone"]);
      await sleep(1500);
      best = found;
    }

    if (!best.phones.length && !best.emails.length) {
      const pageText = document.body ? document.body.innerText || "" : "";
      best.phones = filterPhones(pageText.match(PHONE_RE) || [], postId);
      best.emails = unique(pageText.match(EMAIL_RE) || []);
      best.rawContactText = best.rawContactText || pageText.slice(0, 4000);
    }

    return best;
  }

  async function extractPosterInfo() {
    const basic = scrapeBasic();
    const warnings = [];

    if (!/craigslist\.org$/i.test(location.hostname) && !/\.craigslist\.org$/i.test(location.hostname)) {
      throw new Error("Open a Craigslist listing page first.");
    }

    const looksLikePost =
      document.querySelector("#postingbody") ||
      document.querySelector("button.reply-button") ||
      document.querySelector("a.show-contact") ||
      /\/view\/d\//.test(location.pathname) ||
      /\.html$/i.test(location.pathname);

    if (!looksLikePost) {
      warnings.push("This may not be a listing detail page.");
    }

    const revealed = await revealContact(basic.postId);
    const phones = unique([...(basic.phonesInBody || []), ...(revealed.phones || [])]);
    const emails = unique([...(basic.emailsInBody || []), ...(revealed.emails || [])]);

    if (!phones.length && !emails.length) {
      warnings.push(
        "No phone/email found. Complete any CAPTCHA on the page, then try again."
      );
    }

    return {
      ...basic,
      phones,
      emails,
      phonesRevealed: revealed.phones,
      emailsRevealed: revealed.emails,
      rawContactText: revealed.rawContactText,
      warnings,
    };
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg) return;
    if (msg.type === "PING") {
      sendResponse({ ok: true });
      return;
    }
    if (msg.type !== "EXTRACT_POSTER_INFO") return;
    extractPosterInfo()
      .then((data) => sendResponse({ ok: true, data }))
      .catch((err) =>
        sendResponse({
          ok: false,
          error: err && err.message ? err.message : String(err),
        })
      );
    return true; // async
  });
})();
