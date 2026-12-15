# 💌 TempMail Pro 2027 (v3)

**🔗 Live app: [manishter.github.io/tempmail](https://manishter.github.io/tempmail/)**: a free temp mail / disposable email / throwaway inbox that catches OTP codes automatically.

![TempMail Pro: free temporary email that catches your OTP codes](og-image.png)

Disposable email inbox with **10 free services**, **40+ domains**, **up to 5 inboxes at once**, **QR codes**, automatic failover, and OTP / verification-link detection. Pure HTML, CSS and JS, with no build step and no dependencies.

**Run it:** open `index.html` in a browser.
**Install it as an app:** host the folder (for example on GitHub Pages) and use the browser's *Install app* option. It then works as a PWA with an offline app shell.

## Watch several inboxes at once (v3.1)

- Click **+ Add inbox** (or press `A`) to watch up to **5 addresses** side by side as tabs.
- Every tab is checked in the background. A badge shows unread mail, and a 🔑 appears on a tab when a code arrives there. The code is auto-copied even if you're looking at another tab.
- Switch tabs by clicking them or pressing `1`–`5`. Close a tab with ×; it stays in *Recent addresses*.
- **New address** replaces the current tab. **Add inbox** keeps it and opens another one.
- All open tabs come back when you reload the page.

## QR codes (v3.1)

Click the QR button next to **Copy** (or press `Q`):
- **Email address:** scan with your phone camera to copy the address.
- **Open this inbox:** scan to open *the same inbox* on your phone, with the same mail and codes. This needs the app hosted online (for example GitHub Pages), because a phone can't open a file on your PC. ⚠️ Anyone who scans that code can read the inbox, so keep it private.

The QR generator is built in (no library), so it works offline. It was tested against OpenCV's QR decoder for every size from 1 to 850 characters.

## Email services

| Service | Inbox | Domains | Notes |
|---|---|---|---|
| mail.tm | 🔒 private | changes over time | Lasts until deleted, attachments |
| mail.gw | 🔒 private | changes over time | Same as mail.tm, separate domains |
| tempmail.lol | 🔒 private | random | Inbox lasts 1 hour |
| temp-mail.io | 🔒 private | several | Unofficial API (beta) |
| DropMail | 🔒 private | many | Needs a free `af_` token from dropmail.me/api |
| Guerrilla Mail | 🌐 public | 11 | sharklasers.com, grr.la, pokemail.net, spam4.me… |
| TempMail Plus | 🌐 public | 9 | mailto.plus, fexpost.com, rover.info, any.pink… Unofficial API (beta) |
| Maildrop | 🌐 public | maildrop.cc | Public GraphQL API |
| NenzMail | 🌐 public | random | New API, read defensively (beta) |
| Mailsac | 🌐 public | mailsac.com | Needs a free API key from mailsac.com |

🔒 **Private**: only this browser holds the token or password needed to read the inbox.
🌐 **Public**: anyone who knows the address can read it. The app uses long random names, but don't use these for anything important.

- **New address** picks a random healthy service, private ones first by default. If that service fails, the next one is tried automatically.
- Turn services on or off, and paste free keys, under **Email services**.
- **Beta** services use unofficial APIs. If one breaks, the health check marks it *Unavailable* and the app skips it.

## Performance (v3)

- **No icon font:** an inline SVG sprite replaces Font Awesome, saving about 250 KB and 2 network requests.
- **Instant startup:** the service health check is cached for 6 hours, so a reload restores your inbox with zero extra requests.
- **Adaptive polling:** checks every 4s for the first 3 minutes after a new address (when codes usually arrive), then uses your interval. It slows down 3× in background tabs, backs off on errors and pauses while offline.
- **Keyed rendering:** only rows that changed are updated, and off-screen rows skip layout and paint (`content-visibility`).
- **Parallel fetching:** new message bodies load 3 at a time.
- **Lighter mobile view:** blur effects are turned off on small screens.

## 2027 features

- Installable PWA (manifest and service worker)
- View Transitions when the address changes
- Offline indicator with auto-resume
- Private/public badges and the "Prefer private inboxes" option

## Adding another service

Write a class with `create(user, domain)`, `messages()` and `message(id)` (see the existing adapters in `script.js`), then add one line to `PROVIDERS`.

## Keyboard shortcuts

`C` copy address · `R` refresh · `N` new address · `A` add inbox · `Q` QR code · `1`–`5` switch inbox
