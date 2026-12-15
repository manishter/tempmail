<div align="center">

<img src="banner.png" alt="TempMail Pro: disposable email and OTP catcher" width="100%">

# 💌 TempMail Pro

**Disposable inboxes in one click. Catch OTPs and verification links automatically.**

[![Live Demo](https://img.shields.io/badge/Live_Demo-Open_TempMail_Pro-5b5bd6?style=for-the-badge&logo=googlechrome&logoColor=white)](https://manishter.github.io/tempmail/)
[![Made by Manish Ter](https://img.shields.io/badge/Made_by-Manish_Ter-ec4899?style=for-the-badge)](https://manishter.com.np/)

![HTML5](https://img.shields.io/badge/HTML5-E34F26?logo=html5&logoColor=white)
![CSS3](https://img.shields.io/badge/CSS3-1572B6?logo=css3&logoColor=white)
![JavaScript](https://img.shields.io/badge/Vanilla_JS-F7DF1E?logo=javascript&logoColor=black)
![PWA](https://img.shields.io/badge/PWA-installable-5A0FC8?logo=pwa&logoColor=white)
![Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)
![License: MIT](https://img.shields.io/badge/License-MIT-green)

**10 free email services** · **40+ domains** · **up to 5 inboxes at once** · **QR codes** · **automatic failover**

</div>

---

## 📌 What is this?

Need an email address to sign up somewhere, but don't want spam in your real inbox? **TempMail Pro** gives you a throwaway address instantly, shows incoming mail live, and **pulls out the verification code or link for you**, copying it to your clipboard.

It's pure HTML, CSS and JavaScript, with no build step, no frameworks and no dependencies. Open `index.html` and it works.

## ✨ Features

| | |
|---|---|
| 🔑 **OTP and link detection** | Finds verification codes and links in new mail and auto-copies the code |
| 📬 **Up to 5 inboxes at once** | Watch several addresses side by side as tabs, with unread badges and a 🔑 when a code arrives |
| 🔄 **10 services, auto-failover** | Picks a healthy service at random; if one fails, the next is tried automatically |
| 🔒 **Private inboxes first** | Prefers services where only your browser holds the token to read the inbox |
| 📱 **QR codes** | Send the address, or the whole inbox, to your phone with a scan. The QR generator is built in, with no library |
| ✏️ **Custom addresses** | Choose your own username and domain |
| 📲 **Installable PWA** | Install it like an app; the app shell works offline |
| 🌗 **Light and dark themes** | Follows your system, or set it yourself |
| 🔔 **Alerts** | Sound and desktop notifications for new mail |
| 🛡️ **Safe email viewer** | Emails open in a sandboxed frame, with remote (tracking) images blocked by default |
| ⌨️ **Keyboard shortcuts** | Do everything without the mouse |

## 🚀 How to use it

1. **Open the [live app](https://manishter.github.io/tempmail/)**, or open `index.html` on your computer.
2. **Copy your new address** (press `C`) and use it to sign up anywhere.
3. **Wait a few seconds.** New mail appears automatically, and any code is copied for you.
4. Need another one? Press `N` for a **new address**, or `A` to **add a second inbox**.

> 💡 **Install it as an app:** on the live site, use your browser's **Install app** option (address bar or menu).

## 📬 Email services

| Service | Inbox | Domains | Notes |
|---|---|---|---|
| mail.tm | 🔒 Private | Changes over time | Lasts until deleted, supports attachments |
| mail.gw | 🔒 Private | Changes over time | Same as mail.tm, with separate domains |
| tempmail.lol | 🔒 Private | Random | Inbox lasts 1 hour |
| temp-mail.io | 🔒 Private | Several | Unofficial API *(beta)* |
| DropMail | 🔒 Private | Many | Needs a free `af_` token from dropmail.me/api |
| Guerrilla Mail | 🌐 Public | 11 | sharklasers.com, grr.la, pokemail.net, spam4.me… |
| TempMail Plus | 🌐 Public | 9 | mailto.plus, fexpost.com, rover.info, any.pink… *(beta)* |
| Maildrop | 🌐 Public | maildrop.cc | Public GraphQL API |
| NenzMail | 🌐 Public | Random | New API, read defensively *(beta)* |
| Mailsac | 🌐 Public | mailsac.com | Needs a free API key from mailsac.com |

- 🔒 **Private:** only this browser holds the token or password needed to read the inbox.
- 🌐 **Public:** anyone who knows the address can read it. The app uses long random names, but **don't use these for anything important.**

Turn services on or off and paste free API keys under **Email services**. *Beta* services use unofficial APIs; if one breaks, the health check marks it *Unavailable* and the app skips it.

## 📱 QR codes

Click the QR button next to **Copy**, or press `Q`:

- **Email address:** scan with your phone camera to copy the address.
- **Open this inbox:** scan to open *the same inbox* on your phone, with the same mail and codes. This needs the hosted version, because a phone can't open a file on your PC.

> ⚠️ Anyone who scans the **Open this inbox** code can read that inbox, so keep it private.

## ⌨️ Keyboard shortcuts

| Key | Action |
|---|---|
| `C` | Copy address |
| `R` | Refresh inbox |
| `N` | New address |
| `A` | Add another inbox |
| `Q` | Show QR code |
| `1` – `5` | Switch between inboxes |

## ⚡ Performance

- **No icon font:** an inline SVG sprite replaces Font Awesome, saving about 250 KB and 2 requests.
- **Instant startup:** the service health check is cached for 6 hours, so a reload costs zero extra requests.
- **Adaptive polling:** checks every 4 seconds for the first 3 minutes (when codes usually arrive), then at your chosen interval. It slows down 3× in background tabs, backs off on errors and pauses while offline.
- **Keyed rendering:** only changed rows update, and off-screen rows skip layout (`content-visibility`).
- **Parallel fetching:** new message bodies load 3 at a time.
- **Lighter on mobile:** blur effects are turned off on small screens.

## 🗂️ Project structure

```
├── index.html             # App layout and inline SVG icon sprite
├── script.js              # Service adapters, polling, OTP detection, QR generator
├── styles.css             # Themes, layout and animations
├── sw.js                  # Service worker (caches the app shell, never mail)
├── manifest.webmanifest   # PWA manifest
├── icon.svg               # App icon
└── banner.png             # README banner
```

## 🛠️ Run it locally

```bash
git clone https://github.com/manishter/tempmail.git
cd tempmail
```

Open `index.html` in your browser. That's it. To test the PWA and service worker, serve it over HTTP, for example with `npx serve .` or the VS Code **Live Server** extension.

## 🧩 Add another email service

Write a class with three methods, `create(user, domain)`, `messages()` and `message(id)` (see the existing adapters in `script.js`), then add one line to the `PROVIDERS` list.

## ⚠️ Disclaimer

TempMail Pro is a front end for third-party temporary email services and isn't affiliated with any of them. Temporary inboxes can be read by others (public services) and can disappear at any time. **Never use them for banking, personal accounts or anything you need to recover later.** Please use them responsibly and follow each service's terms.

## 🤝 Contributing

Ideas, bug reports and pull requests are welcome.

1. Fork the repo
2. Create a branch: `git checkout -b feature/my-idea`
3. Commit your changes: `git commit -m "Add my idea"`
4. Push and open a pull request

## 👨‍💻 Author

**Manish Ter**: digital marketer and web developer

[![Website](https://img.shields.io/badge/Website-manishter.com.np-5b5bd6?style=flat-square&logo=googlechrome&logoColor=white)](https://manishter.com.np/)
[![LinkedIn](https://img.shields.io/badge/LinkedIn-manishter-0A66C2?style=flat-square&logo=linkedin&logoColor=white)](https://www.linkedin.com/in/manishter)
[![Instagram](https://img.shields.io/badge/Instagram-themanishter-E4405F?style=flat-square&logo=instagram&logoColor=white)](https://www.instagram.com/themanishter)
[![Facebook](https://img.shields.io/badge/Facebook-themanishter-1877F2?style=flat-square&logo=facebook&logoColor=white)](https://www.facebook.com/themanishter)

## 📄 License

Released under the [MIT License](LICENSE). Free to use, modify and share.

<div align="center">
<br>
⭐ <b>If TempMail Pro saved you from spam, give the repo a star!</b> ⭐
</div>
