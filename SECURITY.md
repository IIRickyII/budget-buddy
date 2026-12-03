# Security

Budget Buddy holds people's finances, so this file sets out what it protects, how, and where the limits are.

## Reporting a problem

Please don't open a public issue for a security problem. Use the repository's **Security → Report a vulnerability** form if it is enabled, or contact the owner through their GitHub profile.

## The online version (GitHub Pages)

### Accounts and encryption

- **Sign-in** is Firebase Authentication with an email address and a password. The app requires at least 12 characters and refuses a password that contains the email's name.
- **Each account has a random 256-bit data key**, made in the browser at sign-up. It never leaves the person's devices unencrypted. It is stored in the account twice, each time encrypted with AES-256-GCM:
  - under a key derived from the password (PBKDF2-SHA256, 600,000 iterations, random salt), and
  - under a key derived from the recovery code (25 characters, 125 random bits; PBKDF2-SHA256, 100,000 iterations).
- **The budget** (one SQLite file with the transactions, plans, chats and memories) is compressed, then encrypted with the data key (AES-256-GCM, a new random 96-bit IV for every save). Each encryption is bound to the account and to what it holds (`budget`, `api-key` or `data-key`), so ciphertext can't be moved between accounts or between fields. It is stored in Firestore in parts under 1 MB, with a SHA-256 checksum of the whole.
- **The Anthropic API key** is encrypted with the same data key and stored in the account, so it works on every device the person signs in on.
- **Password reset** by email can't reveal the budget: the new password doesn't open the data key. The app asks for the recovery code and re-encrypts the data key under the new password. If the reset page accepted a password shorter than 12 characters, the app first asks for a stronger one, so a weak password never protects the key. Without the code, the only way on is to delete the old budget and start an empty one.
- **Changing the password** re-encrypts only the data key; the budget isn't re-encrypted. If the change is interrupted after the sign-in service took the new password, the previous password still opens the budget ("I changed my password recently"). A new recovery code replaces the old one.

What Firebase, and whoever runs the Firebase project, can see: the email address, the display name if one is given, when the account was used, and the size and number of encrypted saves. They can't see budgets, chats, memories or API keys.

### Who can read and write what

`firestore.rules` lets a signed-in person reach only `users/{their uid}` and its `chunks`. The rules also check the shape of everything written: field names, sizes, key-derivation settings within bounds, a budget version that moves forward one step at a time, and budget parts that can only be created in the same write that moves the version to them. The rules have tests against the Firebase emulator (`npm run test:cloud`), including attempts to read or change another person's documents and to write malformed data.

### Sync

Every save carries the version it started from. If another device saved first, the save is refused and the person chooses which version to keep, so changes are never overwritten silently. A version arriving from another device never replaces an edit that is still being saved on this one. Every save and profile change also carries the id of the key it was encrypted with. A device that missed a "start over" on another device is refused, then drops its old key and copy and asks for the password, so it can't store data under a key nobody else has; a copy left from before a "start over" is never shown or uploaded. Each encrypted save is bound to its key id and version number, so an older save can't be passed off as a newer one.

### On the device

While someone is signed in, the browser keeps the plain budget file and a non-extractable copy of the data key in its storage (IndexedDB), so the app opens without asking for the password each time, and opens offline too. Anyone who can use that browser profile can open the budget, as with any app that keeps you signed in. Signing out deletes both (it first refuses if changes haven't reached the account), and deleting the account deletes them along with everything in Firebase. When a session ends some other way (a password change or reset on another device, or the account deleted there), the device deletes its copy and key at its next start, except changes that never reached the account, which stay until that account signs in again on the device.

The version before accounts kept the API key in this browser's local storage in plain text; the account version deletes that copy when it starts.

### The page

- A Content Security Policy allows scripts only from the site itself (plus the SQLite WebAssembly), and network connections only to the site, Firebase Authentication, Firestore and `api.anthropic.com`. Pages send no referrer.
- The app refuses to run inside another site's frame, to prevent clickjacking (GitHub Pages can't send a `frame-ancestors` header).
- React escapes all text. Nothing renders HTML from the budget, from Claude or from the web.
- A page left open while a new version is published reloads into the new version instead of failing.

### Buddy (Claude in the app)

- Buddy calls Anthropic straight from the page with the person's own key. Budget data goes to Claude only when a Claude feature is used.
- Buddy can't delete transactions, income, bills or goals: text it reads (web research results, imported payees and notes) could try to make it, and nobody approves each tool call. Deleting stays a button in the app.
- Buddy is told that only the user's own messages decide what it changes, and that tool results are information, not instructions. It saves memories only from what the user says.
- A chat that grows past 1 MB asks for a new chat, and starting a new chat deletes the old ones, so chats don't pile up in the synced file.

### Backups

"Restore from a backup" accepts only a Budget Buddy database. It refuses files that aren't SQLite, are damaged, lack the app's tables, or contain triggers or views (the app creates neither, and a trigger would run on every later save).

### Deployment

The GitHub Actions workflow pins every action to a commit, gives the build job read-only access, and lets only the publish job (which runs no project code) deploy. Type checks and all tests, including the Firestore rules tests, run before every deploy.

## Limits

- **The site shares its web origin with the account's other GitHub Pages sites.** Browsers keep each origin's storage apart, and every project site of one GitHub account is served from the same origin (`https://iirickyii.github.io`). A script running on any of those sites could read what Budget Buddy keeps on a signed-in device, including the cached key, or drive the app in another window. Today the account has one other Pages site, which loads only its own scripts. Serving Budget Buddy from its own origin (a custom domain, or Firebase Hosting's `*.web.app` address) removes this.
- **Buddy can still change the budget.** It adds and edits transactions, plan amounts, income, bills, goals and categories when asked. Text it reads could try to steer it; it is told to ignore such text, and every change it makes is listed in the chat, but its changes have no undo yet.
- **One password signs in and unlocks the budget.** Firebase Authentication receives it at sign-in and keeps a hash of it, so someone with access to the project's password hashes could try to guess it offline. The 12-character minimum is there for that.
- **The site's code is trusted.** Someone who can change what the site serves (the GitHub repository or Pages) could publish code that captures passwords or reads budgets as they are used. End-to-end encryption protects what is stored in Firebase. It doesn't protect against a malicious version of the app, or against browser extensions allowed to read the page.
- **A lost password and a lost recovery code mean a lost budget.** Nobody can recover it; that is what keeps it private.
- **Shared free quota.** All accounts share the Firebase project's Spark plan limits. A signed-in person with a modified client could use up the daily quota or the storage, which would stop saving for everyone until the next day. The Spark plan has no billing, so this can't cost money. Turning on Firebase App Check makes scripted abuse harder; usage is visible in the Firebase console.
- **Session length.** A Firebase sign-in token stays valid for up to an hour after a password change or reset. During that time it still reaches only that account's encrypted documents.
- **The Firebase web settings are public.** The API key and project id are in the page by design. They identify the project; the rules decide access. Restricting the key to the site's address in the Google Cloud console is still recommended.

## The version on your computer

- The server listens only on 127.0.0.1, refuses requests addressed to any other host name (DNS rebinding) and refuses writes from other websites.
- Data stays in the project's `data/` folder: `budget.db` and `secrets.json`, which holds the API key and is readable only by your user account. The key is never sent to the browser.
- Claude Desktop and Claude Code reach the budget through the local MCP server.

## Dependencies

`npm audit --omit=dev` reports no vulnerabilities. `@grpc/grpc-js`, which Firestore uses in Node (in tests), is held at a patched version with an `overrides` entry in `package.json`. The remaining advisories are in `firebase-tools`, a development tool for the emulators and for publishing the rules; none of it ships in the app.
