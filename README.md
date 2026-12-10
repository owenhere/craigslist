# Craigslist Alerts

Chrome extension (Checker Plus–style) for Craigslist:

- Watch a Craigslist **search URL**
- Desktop **notification** when a new post appears
- Click the notification (or an unread item in the popup) to **open that post**
- Optional: get poster phone/email on the open listing tab

## Setup / build

```bash
cd D:\project\hlook
npm run build
```

## Install

1. `chrome://extensions` → Developer mode ON  
2. **Load unpacked** → `D:\project\hlook\dist`  
3. Allow notifications if Chrome asks

## Use

1. Open the extension popup  
2. Paste a Craigslist search URL, e.g.  
   `https://sfbay.craigslist.org/search/sss?query=bike`  
3. Set check interval (minutes) → **Save**  
4. First check only remembers current posts (no flood)  
5. Later new posts → notification + unread list  
6. Click notification or unread row → opens the listing

## Notes

- Polling uses Craigslist’s public search HTML (same as browsing).  
- Contact phone still needs reply/CAPTCHA on the post page.  
- Keep the poll interval reasonable to avoid rate limits.
