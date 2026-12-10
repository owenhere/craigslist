/**
 * Parse Craigslist search HTML for listing cards.
 * Prefers the no-JS static results block Craigslist still embeds.
 */
export function parseSearchHtml(html, pageUrl) {
  const listings = [];
  const seen = new Set();

  // Static result cards:
  // <li class="cl-static-search-result" title="...">
  //   <a href="https://www.craigslist.org/view/d/.../ID">
  const staticRe =
    /<li[^>]*class="[^"]*cl-static-search-result[^"]*"[^>]*title="([^"]*)"[^>]*>[\s\S]*?<a[^>]*href="([^"]+)"/gi;

  let match;
  while ((match = staticRe.exec(html)) !== null) {
    const title = decodeEntities(match[1]).trim();
    const url = absolutize(match[2], pageUrl);
    const id = listingIdFromUrl(url) || url;
    if (!title || !url || seen.has(id)) continue;
    seen.add(id);
    listings.push({ id, title, url });
  }

  // Fallback: any /view/d/ links
  if (!listings.length) {
    const linkRe = /href="(https?:\/\/[^"]*craigslist\.org\/view\/d\/[^"]+)"/gi;
    while ((match = linkRe.exec(html)) !== null) {
      const url = match[1];
      const id = listingIdFromUrl(url) || url;
      if (seen.has(id)) continue;
      seen.add(id);
      const titleGuess = url.split("/view/d/")[1]?.split("/")[0] || "Craigslist post";
      listings.push({
        id,
        title: decodeEntities(titleGuess.replace(/-/g, " ")),
        url,
      });
    }
  }

  // Classic result-row fallback
  if (!listings.length) {
    const classicRe =
      /<li[^>]*class="[^"]*result-row[^"]*"[^>]*data-pid="(\d+)"[\s\S]*?<a[^>]*class="[^"]*result-title[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
    while ((match = classicRe.exec(html)) !== null) {
      const id = match[1];
      const url = absolutize(match[2], pageUrl);
      const title = decodeEntities(match[3].replace(/<[^>]+>/g, "")).trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      listings.push({ id, title, url });
    }
  }

  return listings;
}

export function listingIdFromUrl(url) {
  try {
    const u = new URL(url);
    const parts = u.pathname.split("/").filter(Boolean);
    // /view/d/slug/uniqueId
    if (parts[0] === "view" && parts[1] === "d" && parts[3]) return parts[3];
    const html = parts.find((p) => /^\d{8,12}\.html$/.test(p));
    if (html) return html.replace(".html", "");
    return parts[parts.length - 1] || url;
  } catch {
    return url;
  }
}

function absolutize(href, pageUrl) {
  try {
    return new URL(href, pageUrl).href;
  } catch {
    return href;
  }
}

function decodeEntities(text) {
  return String(text || "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ");
}
