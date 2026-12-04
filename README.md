# ⚔️ Math Arena

An online multiplayer math battle game built for school use (grades 1–7).

Students log in with a username and password, pick their grade level, and battle
each other by answering math questions — correct answers power their attacks!

## Features

- 🔐 **Accounts** — username + password login, passwords hashed (scrypt), no personal info needed
- 🎚️ **Grade selector (1–7)** — questions scale from easy (grade 1) to hard (grade 7)
- ⚔️ **Online PvP battles** — create a room, invite a classmate, take turns answering math to attack
- 🤖 **Practice mode** — battle the MathBot solo
- 🛒 **Shop** — swords (more damage), armor (more HP + shield), and avatar skins
- 🎒 **Inventory** — equip your sword, armor, and skin
- 🎫 **Battle Pass** — 30 tiers of rewards; premium track with exclusive skins/armor/swords
- 💬 **Chat** — global chat and per-room chat with a built-in word filter
- 🎙️ **Voice chat** — push-to-talk voice inside battle rooms (WebRTC, peer-to-peer)
- 👑 **Owner account** — the owner has everything unlocked plus an admin panel

## Quick start

You need [Node.js](https://nodejs.org) 18 or newer (works on a school laptop, a
Raspberry Pi, or any small server on the school network).

```bash
npm install
npm start
```

Then everyone on the same network opens: `http://<school-computer-ip>:3000`

To find the host computer's IP: Windows → `ipconfig`, Mac/Linux → `ifconfig | grep inet`

## Owner account 👑

- Username: `MrZorix` — shown in-game as **MrZorix (owner)**
- Password: **never stored in the code.** On every start the server takes the
  password from (in order): the `OWNER_PASSWORD` environment variable, the file
  `data/owner-password.txt`, or it generates a new one — prints it in the
  terminal and saves it to that file (which is never uploaded to GitHub).

**Change the password any time:** log in as MrZorix → 👑 Admin tab →
🔑 *Change my password* (this also updates `data/owner-password.txt` so it
survives restarts). You can also set a specific one when starting:

```bash
OWNER_PASSWORD=MySecretPassword npm start
```

**Upgrading from an old version?** The server automatically replaces whatever
owner password was saved before — the password printed at startup is the one
that works.

The owner gets:
- Infinite coins, every item unlocked, level 99, crown badge
- **Admin panel** (👑 Admin tab): list players, give coins, set levels, unlock all
  items, grant premium battle pass, ban/unban, reset passwords, delete accounts,
  and broadcast server-wide announcements

## Voice chat notes 🎙️

- Voice uses **push-to-talk**: hold the 🎤 button to speak, release to mute.
  This keeps the classroom quiet by default.
- Browsers only allow microphone access on `localhost` or **HTTPS**. On plain
  HTTP only the host machine gets mic access. For whole-class voice, put the
  server behind HTTPS (e.g. a school reverse proxy or a free Cloudflare tunnel).

## Safety

- Passwords are salted + hashed with scrypt (never stored in plain text)
- Chat has a word filter; the owner can ban or delete accounts instantly
- No data leaves the school network except MathBot question generation (all local)
- Player data is stored in `data/users.json` — back up or delete it to reset

## Tests

```bash
npm test   # or: node test/smoke.test.js
```

Runs an end-to-end suite: registration, login, owner account, chat, rooms,
voice room membership, a full PvP battle to a winner, shop, inventory,
battle pass claims, and admin actions.

## Controls

| Action | How |
| --- | --- |
| Attack | Answer the math question (tap a choice, or type a fraction) |
| Talk | Hold 🎤 HOLD TO TALK while in a room's voice chat |
| Chat | Type in the chat box (global in lobby, room chat inside rooms) |
