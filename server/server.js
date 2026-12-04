const express = require('express');
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const { makeQuestion, checkAnswer } = require('./questions');
const { SHOP, getItem, ITEM_KIND, STARTER_KIT, BP_TIERS, BP_XP_PER_TIER, BP_PREMIUM_PRICE, bpReward } = require('./items');
const store = require('./store');

const PORT = process.env.PORT || 3000;
const OWNER_NAME = 'MrZorix';
let OWNER_PASSWORD = process.env.OWNER_PASSWORD;
if (!OWNER_PASSWORD) {
  const pwFile = path.join(__dirname, '..', 'data', 'owner-password.txt');
  try {
    OWNER_PASSWORD = fs.readFileSync(pwFile, 'utf8').trim();
  } catch {}
  if (!OWNER_PASSWORD) {
    OWNER_PASSWORD = crypto.randomBytes(9).toString('base64url');
    fs.mkdirSync(path.dirname(pwFile), { recursive: true });
    fs.writeFileSync(pwFile, OWNER_PASSWORD);
    console.log(`Generated owner password (saved to data/owner-password.txt): ${OWNER_PASSWORD}`);
  }
}
const TURN_SECONDS = 20;

const BAD_WORDS = ['badword1', 'badword2'];
const clean = (t) => BAD_WORDS.reduce((s, w) => s.split(w).join('*'.repeat(w.length)), t);

const hash = (password, salt) =>
  crypto.scryptSync(String(password), salt, 64).toString('hex');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

store.load();

(function ensureOwner() {
  const existing = store.get(OWNER_NAME);
  if (existing) {
    existing.salt = crypto.randomBytes(16).toString('hex');
    existing.passHash = hash(OWNER_PASSWORD, existing.salt);
    store.save();
    console.log(`Owner account "${OWNER_NAME}" ready — password loaded from ${process.env.OWNER_PASSWORD ? 'OWNER_PASSWORD env' : 'data/owner-password.txt'}`);
    return;
  }
  const salt = crypto.randomBytes(16).toString('hex');
  store.create(OWNER_NAME, {
    username: OWNER_NAME,
    salt,
    passHash: hash(OWNER_PASSWORD, salt),
    isOwner: true,
    coins: 999999,
    xp: store.xpForLevel(99),
    level: 99,
    grade: 7,
    wins: 0,
    losses: 0,
    streak: 0,
    inventory: [...STARTER_KIT, ...SHOP.SWORDS.map((i) => i.id), ...SHOP.ARMORS.map((i) => i.id), ...SHOP.SKINS.map((i) => i.id)],
    equipped: { sword: 'sword_owner', armor: 'armor_owner', skin: 'skin_alien_king' },
    battlePass: { premium: true, xp: BP_TIERS * BP_XP_PER_TIER, tier: BP_TIERS, claimed: [] },
    banned: false,
    createdAt: Date.now()
  });
  console.log(`Owner account "${OWNER_NAME}" created`);
})();

const sessions = new Map();
const sockets = new Map();

function newUser(username, password, grade) {
  const salt = crypto.randomBytes(16).toString('hex');
  return store.create(username, {
    username: String(username).toLowerCase(),
    salt,
    passHash: hash(password, salt),
    isOwner: false,
    coins: 200,
    xp: 0,
    level: 1,
    grade: Math.min(7, Math.max(1, grade | 0 || 1)),
    wins: 0,
    losses: 0,
    streak: 0,
    inventory: [...STARTER_KIT],
    equipped: { sword: 'sword_wood', armor: 'armor_none', skin: 'skin_fox' },
    battlePass: { premium: false, xp: 0, tier: 0, claimed: [] },
    banned: false,
    createdAt: Date.now()
  });
}

function userForSocket(ws) {
  return ws.username ? store.get(ws.username) : null;
}

function send(ws, type, data) {
  if (ws.readyState === 1) ws.send(JSON.stringify({ type, ...data }));
}

function broadcast(type, data, exceptName) {
  const msg = JSON.stringify({ type, ...data });
  for (const [name, ws] of sockets) {
    if (name !== exceptName && ws.readyState === 1) ws.send(msg);
  }
}

function roomUsernames(room) {
  return [...room.members];
}

function sendRoom(room, type, data) {
  for (const name of room.members) {
    const ws = sockets.get(name);
    if (ws) send(ws, type, data);
  }
}

const rooms = new Map();
let roomSeq = 1;

function createRoom(title, host, mode) {
  const id = 'room_' + roomSeq++;
  const room = { id, name: title, mode, host, members: [host], battle: null, voice: new Set() };
  rooms.set(id, room);
  return room;
}

function lobbyView() {
  return [...rooms.values()]
    .filter((r) => r.mode !== 'practice')
    .map((r) => ({ id: r.id, name: r.name, host: r.host, members: roomUsernames(r), inBattle: Boolean(r.battle) }));
}

function onlineNames() {
  return [...sockets.keys()];
}

function statsFor(name) {
  const u = store.get(name);
  if (!u) return null;
  return { username: u.username, level: u.level, grade: u.grade, wins: u.wins, losses: u.losses, isOwner: Boolean(u.isOwner), skin: getItem(u.equipped.skin) };
}

function battleView(room) {
  const b = room.battle;
  if (!b) return null;
  return {
    players: b.players.map((p) => ({ ...statsFor(p), hp: b.hp[p.name], maxHp: b.maxHp[p.name], shield: b.shield[p.name] || 0 })),
    turn: b.turn,
    question: b.pendingQuestion ? { q: b.pendingQuestion.q, choices: b.pendingQuestion.choices } : null,
    answered: b.answeredThisTurn,
    turnEndsAt: b.turnEndsAt,
    log: b.log.slice(-12),
    winner: b.winner || null
  };
}

function grantWin(winnerName, loserName, room) {
  const w = store.get(winnerName);
  const l = store.get(loserName);
  if (w) {
    const base = 120 + 20 * Math.max(0, (l ? l.level : 1) - w.level);
    w.coins += base;
    w.xp += 80;
    w.wins += 1;
    w.streak = (w.streak || 0) + 1;
    w.battlePass.xp += 100;
    w.battlePass.tier = Math.min(BP_TIERS, Math.floor(w.battlePass.xp / BP_XP_PER_TIER));
    w.level = store.levelFromXp(w.xp);
  }
  if (l) {
    l.xp += 25;
    l.battlePass.xp += 35;
    l.battlePass.tier = Math.min(BP_TIERS, Math.floor(l.battlePass.xp / BP_XP_PER_TIER));
    l.level = store.levelFromXp(l.xp);
    l.losses += 1;
    l.streak = 0;
  }
  store.save();
}

function endBattle(room, winnerName) {
  const b = room.battle;
  if (!b || b.winner) return;
  b.winner = winnerName;
  b.log.push({ t: 'system', text: `🏆 ${winnerName} wins the battle!` });
  const loser = b.players.find((p) => p !== winnerName);
  if (b.mode === 'pvp' && loser) grantWin(winnerName, loser, room);
  else if (b.mode === 'practice') {
    const p = store.get(b.players[0]);
    if (p) {
      p.coins += 40;
      p.xp += 30;
      p.battlePass.xp += 40;
      p.battlePass.tier = Math.min(BP_TIERS, Math.floor(p.battlePass.xp / BP_XP_PER_TIER));
      p.level = store.levelFromXp(p.xp);
      store.save();
    }
  }
  sendRoom(room, 'battle:state', { battle: battleView(room) });
  b.turnTimer && clearTimeout(b.turnTimer);
  setTimeout(() => {
    if (rooms.get(room.id) === room) {
      room.battle = null;
      sendRoom(room, 'room:update', { room: roomView(room) });
      broadcast('lobby:rooms', { rooms: lobbyView() });
    }
  }, 8000);
}

function dealDamage(room, attacker, dmg) {
  const b = room.battle;
  const defender = b.players.find((p) => p !== attacker);
  const total = Math.max(1, dmg - (b.shield[defender] || 0));
  b.hp[defender] -= total;
  b.log.push({ t: 'hit', text: `${attacker} dealt ${total} damage to ${defender}` });
  if (b.hp[defender] <= 0) {
    b.hp[defender] = 0;
    endBattle(room, attacker);
    return true;
  }
  return false;
}

function nextTurn(room, stayOnSame) {
  const b = room.battle;
  if (!b || b.winner) return;
  b.turn = stayOnSame ? b.turn : 1 - b.turn;
  b.answeredThisTurn = false;
  b.pendingQuestion = null;
  const attacker = b.players[b.turn];
  if (b.mode === 'practice' || attacker === '__bot__') {
    startTurn(room);
    return;
  }
  const u = store.get(attacker);
  b.pendingQuestion = makeQuestion(u ? u.grade : 3);
  b.turnEndsAt = Date.now() + TURN_SECONDS * 1000;
  sendRoom(room, 'battle:state', { battle: battleView(room) });
  b.turnTimer && clearTimeout(b.turnTimer);
  b.turnTimer = setTimeout(() => {
    if (room.battle === b && !b.answeredThisTurn && !b.winner) {
      b.log.push({ t: 'system', text: `⏱️ ${attacker} ran out of time!` });
      nextTurn(room);
      sendRoom(room, 'battle:state', { battle: battleView(room) });
    }
  }, TURN_SECONDS * 1000);
}

function botStats() {
  return { username: '🤖 MathBot', level: 3, hp: 60, maxHp: 60, isOwner: false };
}

function startTurn(room) {
  const b = room.battle;
  if (!b || b.winner) return;
  if (b.mode === 'practice') {
    const attackerName = b.players[b.turn];
    if (attackerName === '__bot__') {
      const dmg = 8 + Math.floor(Math.random() * 10);
      b.log.push({ t: 'hit', text: `🤖 MathBot hit you for ${dmg} damage` });
      const done = dealDamageTo(room, b.players[0], dmg);
      if (!done) nextTurn(room);
      else sendRoom(room, 'battle:state', { battle: battleView(room) });
      return;
    }
    const u = store.get(attackerName);
    b.pendingQuestion = makeQuestion(u ? u.grade : 3);
    b.turnEndsAt = Date.now() + TURN_SECONDS * 1000;
    sendRoom(room, 'battle:state', { battle: battleView(room) });
    b.turnTimer && clearTimeout(b.turnTimer);
    b.turnTimer = setTimeout(() => {
      if (room.battle === b && !b.answeredThisTurn && !b.winner) {
        b.log.push({ t: 'system', text: '⏱️ Time is up! You missed your attack.' });
        nextTurn(room);
        sendRoom(room, 'battle:state', { battle: battleView(room) });
      }
    }, TURN_SECONDS * 1000);
  } else {
    nextTurn(room, true);
  }
}

function dealDamageTo(room, defenderName, dmg) {
  const b = room.battle;
  const total = Math.max(1, dmg - (b.shield[defenderName] || 0));
  b.hp[defenderName] -= total;
  b.log.push({ t: 'hit', text: `${defenderName} took ${total} damage` });
  if (b.hp[defenderName] <= 0) {
    b.hp[defenderName] = 0;
    const winner = b.players.find((p) => p !== defenderName);
    endBattle(room, winner);
    return true;
  }
  return false;
}

function roomView(room) {
  return {
    id: room.id,
    name: room.name,
    host: room.host,
    mode: room.mode,
    members: room.members.map((m) => (m === '__bot__' ? botStats() : statsFor(m))),
    inBattle: Boolean(room.battle),
    voice: [...room.voice]
  };
}

wss.on('connection', (ws) => {
  ws.username = null;

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    try { handleMessage(ws, msg); } catch (err) { console.error('msg error:', err); }
  });

  ws.on('close', () => {
    if (!ws.username) return;
    const name = ws.username;
    sockets.delete(name);
    for (const room of rooms.values()) {
      if (room.members.includes(name)) {
        room.voice.delete(name);
        if (room.battle && !room.battle.winner) {
          const winner = room.members.find((m) => m !== name);
          if (winner) endBattle(room, winner);
        }
        room.members = room.members.filter((m) => m !== name);
        if (room.members.length === 0) {
          rooms.delete(room.id);
        } else {
          if (room.host === name) room.host = room.members[0];
          sendRoom(room, 'room:update', { room: roomView(room) });
        }
        broadcast('lobby:rooms', { rooms: lobbyView() });
      }
    }
    broadcast('presence', { online: onlineNames() });
  });
});

function handleMessage(ws, msg) {
  const type = msg.type;

  if (type === 'auth') {
    const user = store.get(msg.token ? (sessions.get(msg.token) || '') : '');
    if (!user) return send(ws, 'auth:error', { error: 'Please log in again' });
    if (user.banned) return send(ws, 'auth:error', { error: 'This account is banned' });
    if (sockets.has(user.username)) {
      const old = sockets.get(user.username);
      if (old && old.readyState === 1) old.close();
    }
    ws.username = user.username;
    sockets.set(user.username, ws);
    send(ws, 'auth:ok', {
      you: store.publicUser(user),
      rooms: lobbyView(),
      online: onlineNames(),
      shop: SHOP,
      bpConfig: { tiers: BP_TIERS, xpPerTier: BP_XP_PER_TIER, premiumPrice: BP_PREMIUM_PRICE }
    });
    broadcast('presence', { online: onlineNames() });
    return;
  }

  const user = userForSocket(ws);
  if (!user) return send(ws, 'error', { message: 'Not authenticated' });
  const name = user.username;

  switch (type) {
    case 'lobby:refresh': {
      send(ws, 'lobby:rooms', { rooms: lobbyView() });
      send(ws, 'presence', { online: onlineNames() });
      break;
    }

    case 'profile:update': {
      if (msg.grade) user.grade = Math.min(7, Math.max(1, msg.grade | 0));
      store.save();
      send(ws, 'profile:ok', { you: store.publicUser(user) });
      break;
    }

    case 'room:create': {
      if (msg.mode === 'practice') {
        const room = createRoom(name + ' vs Bot', name, 'practice');
        room.members.push('__bot__');
        rooms.set(room.id, room);
        send(ws, 'room:joined', { room: roomView(room) });
        break;
      }
      const existing = [...rooms.values()].find((r) => r.members.includes(name));
      if (existing) return send(ws, 'error', { message: 'You are already in a room' });
      const room = createRoom(`${name}'s arena`, name, 'pvp');
      send(ws, 'room:joined', { room: roomView(room) });
      broadcast('lobby:rooms', { rooms: lobbyView() });
      break;
    }

    case 'room:join': {
      const room = rooms.get(msg.roomId);
      if (!room || room.mode === 'practice') return send(ws, 'error', { message: 'Room not found' });
      if (room.members.includes(name)) return send(ws, 'error', { message: 'Already joined' });
      if (room.members.length >= 2 || room.battle) return send(ws, 'error', { message: 'Room is full' });
      const other = [...rooms.values()].find((r) => r.members.includes(name));
      if (other) return send(ws, 'error', { message: 'Leave your current room first' });
      room.members.push(name);
      send(ws, 'room:joined', { room: roomView(room) });
      sendRoom(room, 'room:update', { room: roomView(room) });
      broadcast('lobby:rooms', { rooms: lobbyView() });
      break;
    }

    case 'room:leave': {
      const room = rooms.get(msg.roomId);
      if (!room) break;
      if (room.battle && !room.battle.winner) {
        const winner = room.members.find((m) => m !== name);
        if (winner) endBattle(room, winner);
      }
      room.members = room.members.filter((m) => m !== name);
      room.voice.delete(name);
      if (room.members.length === 0) rooms.delete(room.id);
      else {
        if (room.host === name) room.host = room.members[0];
        sendRoom(room, 'room:update', { room: roomView(room) });
      }
      send(ws, 'room:left', {});
      broadcast('lobby:rooms', { rooms: lobbyView() });
      break;
    }

    case 'battle:start': {
      const room = rooms.get(msg.roomId);
      if (!room || room.host !== name || room.battle) break;
      if (room.members.length < 2) break;
      const hp = {};
      const maxHp = {};
      const shield = {};
      for (const m of room.members) {
        if (m === '__bot__') {
          hp[m] = 60;
          maxHp[m] = 60;
          shield[m] = 0;
        } else {
          const u = store.get(m);
          const armor = getItem(u.equipped.armor);
          hp[m] = 100 + (armor ? armor.hp : 0);
          maxHp[m] = hp[m];
          shield[m] = armor ? armor.def : 0;
        }
      }
      room.battle = {
        players: room.members,
        mode: room.mode,
        hp,
        maxHp,
        shield,
        turn: Math.random() < 0.5 ? 0 : 1,
        pendingQuestion: null,
        answeredThisTurn: false,
        turnEndsAt: 0,
        log: [{ t: 'system', text: '⚔️ Battle started! Good luck!' }],
        winner: null,
        turnTimer: null
      };
      sendRoom(room, 'battle:started', { battle: battleView(room) });
      broadcast('lobby:rooms', { rooms: lobbyView() });
      startTurn(room);
      break;
    }

    case 'battle:answer': {
      const room = rooms.get(msg.roomId);
      if (!room || !room.battle || room.battle.winner) break;
      const b = room.battle;
      const attacker = b.players[b.turn];
      if (attacker !== name || b.answeredThisTurn) break;
      const q = b.pendingQuestion;
      if (!q || Date.now() > b.turnEndsAt + 1500) {
        nextTurn(room);
        sendRoom(room, 'battle:state', { battle: battleView(room) });
        break;
      }
      b.answeredThisTurn = true;
      const correct = checkAnswer(q, msg.answer);
      if (correct) {
        const u = store.get(name);
        const sword = getItem(u.equipped.sword);
        const secondsLeft = Math.max(0, (b.turnEndsAt - Date.now()) / 1000);
        const speedBonus = Math.round(secondsLeft * 0.8);
        const dmg = (sword ? sword.dmg : 5) + speedBonus;
        const done = dealDamage(room, name, dmg);
        b.pendingQuestion = null;
        if (!done) nextTurn(room);
      } else {
        b.log.push({ t: 'miss', text: `❌ ${name} got it wrong — attack missed!` });
        b.pendingQuestion = null;
        nextTurn(room);
      }
      sendRoom(room, 'battle:state', { battle: battleView(room) });
      break;
    }

    case 'battle:rematch': {
      const room = rooms.get(msg.roomId);
      if (!room || room.host !== name || room.battle) break;
      if (room.members.length < 2) break;
      handleMessage(ws, { type: 'battle:start', roomId: room.id });
      break;
    }

    case 'chat': {
      const text = clean(String(msg.text || '').slice(0, 300)).trim();
      if (!text) break;
      const isOwner = Boolean(user.isOwner);
      const entry = {
        t: Date.now(),
        from: name,
        skin: getItem(user.equipped.skin),
        text,
        owner: isOwner
      };
      if (msg.channel === 'room' && msg.roomId && rooms.has(msg.roomId)) {
        sendRoom(rooms.get(msg.roomId), 'chat', { channel: 'room', msg: entry });
      } else {
        broadcast('chat', { channel: 'global', msg: entry });
      }
      break;
    }

    case 'voice:join': {
      const room = rooms.get(msg.roomId);
      if (!room) break;
      room.voice.add(name);
      sendRoom(room, 'voice:members', { members: [...room.voice], joined: name });
      for (const other of room.voice) {
        if (other === name) continue;
        const ows = sockets.get(other);
        if (ows) send(ows, 'voice:peer-joined', { peer: name });
      }
      send(ws, 'voice:joined', { members: [...room.voice] });
      break;
    }

    case 'voice:leave': {
      const room = rooms.get(msg.roomId);
      if (!room) break;
      room.voice.delete(name);
      sendRoom(room, 'voice:members', { members: [...room.voice], left: name });
      break;
    }

    case 'voice:signal': {
      const target = sockets.get(msg.to);
      if (target && target.username) {
        send(target, 'voice:signal', { from: name, data: msg.data });
      }
      break;
    }

    case 'voice:mute': {
      const room = [...rooms.values()].find((r) => r.members.includes(name));
      if (room) sendRoom(room, 'voice:muted', { name, muted: Boolean(msg.muted) });
      break;
    }

    case 'shop:buy': {
      const item = getItem(msg.itemId);
      if (!item) return send(ws, 'error', { message: 'Item not found' });
      if (item.owner && !user.isOwner) return send(ws, 'error', { message: 'Owner only item 👑' });
      if (user.inventory.includes(item.id)) return send(ws, 'error', { message: 'You already own this' });
      if (item.premium === 'bp' && !user.isOwner) return send(ws, 'error', { message: 'This item only comes from the Battle Pass' });
      const price = user.isOwner ? 0 : item.price;
      if (price === null || price === undefined) return send(ws, 'error', { message: 'Item not for sale' });
      if (user.coins < price) return send(ws, 'error', { message: 'Not enough coins!' });
      user.coins -= price;
      user.inventory.push(item.id);
      store.save();
      send(ws, 'shop:bought', { itemId: item.id, you: store.publicUser(user) });
      break;
    }

    case 'inventory:equip': {
      const item = getItem(msg.itemId);
      const kind = ITEM_KIND[msg.itemId];
      if (!item || !kind || !user.inventory.includes(item.id)) return send(ws, 'error', { message: 'You do not own that' });
      user.equipped[kind] = item.id;
      store.save();
      send(ws, 'inventory:ok', { you: store.publicUser(user) });
      break;
    }

    case 'bp:buy-premium': {
      if (user.isOwner || user.battlePass.premium) return send(ws, 'error', { message: 'Premium already active' });
      if (user.coins < BP_PREMIUM_PRICE) return send(ws, 'error', { message: 'Not enough coins!' });
      user.coins -= BP_PREMIUM_PRICE;
      user.battlePass.premium = true;
      store.save();
      send(ws, 'bp:ok', { you: store.publicUser(user) });
      break;
    }

    case 'bp:claim': {
      const tier = Math.min(user.battlePass.tier, BP_TIERS);
      const want = Math.min(BP_TIERS, msg.tier | 0);
      if (want <= 0 || want > tier) return send(ws, 'error', { message: 'Tier not reached yet' });
      const premium = user.battlePass.premium || user.isOwner;
      const key = String(want);
      user.battlePass.claimed = user.battlePass.claimed || [];
      if (user.battlePass.claimed.includes(key)) return send(ws, 'error', { message: 'Already claimed' });
      if (!premium && want % 5 !== 0) {
        return send(ws, 'error', { message: 'Free pass claims every 5 tiers — buy Premium for every tier! 🎫' });
      }
      user.battlePass.claimed.push(key);
      const reward = bpReward(want, premium);
      if (reward.kind === 'coins' && !user.isOwner) user.coins += reward.amount;
      if (reward.kind === 'item' && !user.inventory.includes(reward.id)) user.inventory.push(reward.id);
      store.save();
      send(ws, 'bp:claimed', { tier: want, reward, you: store.publicUser(user) });
      break;
    }

    case 'admin': {
      if (!user.isOwner) return send(ws, 'error', { message: 'Owner only 👑' });
      const action = msg.action;
      const targetName = String(msg.target || '').toLowerCase();
      const target = store.get(targetName);
      switch (action) {
        case 'list-users':
          send(ws, 'admin:users', {
            users: Object.values(store.all()).map((u) => ({
              username: u.username,
              level: u.level,
              coins: u.coins,
              banned: Boolean(u.banned),
              isOwner: Boolean(u.isOwner),
              wins: u.wins,
              losses: u.losses,
              premium: Boolean(u.battlePass.premium)
            }))
          });
          break;
        case 'give-coins':
          if (target) {
            target.coins += msg.amount | 0;
            store.save();
            send(ws, 'admin:ok', { message: `Gave ${msg.amount} coins to ${targetName}` });
            const tws = sockets.get(targetName);
            if (tws) send(tws, 'you:update', { you: store.publicUser(target) });
          }
          break;
        case 'set-level':
          if (target) {
            target.level = Math.max(1, msg.amount | 0);
            target.xp = store.xpForLevel(target.level);
            store.save();
            send(ws, 'admin:ok', { message: `${targetName} is now level ${target.level}` });
            const tws2 = sockets.get(targetName);
            if (tws2) send(tws2, 'you:update', { you: store.publicUser(target) });
          }
          break;
        case 'unlock-all':
          if (target) {
            for (const item of [...SHOP.SWORDS, ...SHOP.ARMORS, ...SHOP.SKINS]) {
              if (!target.inventory.includes(item.id)) target.inventory.push(item.id);
            }
            store.save();
            send(ws, 'admin:ok', { message: `Unlocked everything for ${targetName}` });
            const tws3 = sockets.get(targetName);
            if (tws3) send(tws3, 'you:update', { you: store.publicUser(target) });
          }
          break;
        case 'give-premium':
          if (target) {
            target.battlePass.premium = true;
            store.save();
            send(ws, 'admin:ok', { message: `${targetName} now has premium battle pass` });
          }
          break;
        case 'ban':
          if (target && !target.isOwner) {
            target.banned = true;
            store.save();
            const tws4 = sockets.get(targetName);
            if (tws4) { send(tws4, 'banned', {}); tws4.close(); }
            sockets.delete(targetName);
            send(ws, 'admin:ok', { message: `Banned ${targetName}` });
          }
          break;
        case 'unban':
          if (target) {
            target.banned = false;
            store.save();
            send(ws, 'admin:ok', { message: `Unbanned ${targetName}` });
          }
          break;
        case 'reset-password': {
          if (target && !target.isOwner) {
            const salt = crypto.randomBytes(16).toString('hex');
            const pw = msg.password || 'school123';
            target.salt = salt;
            target.passHash = hash(pw, salt);
            store.save();
            send(ws, 'admin:ok', { message: `Password for ${targetName} reset to "${pw}"` });
          }
          break;
        }
        case 'delete-user':
          if (target && !target.isOwner) {
            store.remove(targetName);
            const tws5 = sockets.get(targetName);
            if (tws5) tws5.close();
            sockets.delete(targetName);
            send(ws, 'admin:ok', { message: `Deleted ${targetName}` });
          }
          break;
        case 'set-own-password': {
          const pw = String(msg.password || '');
          if (pw.length < 4) {
            send(ws, 'admin:ok', { message: 'Password must be at least 4 characters' });
            break;
          }
          const salt = crypto.randomBytes(16).toString('hex');
          user.salt = salt;
          user.passHash = hash(pw, salt);
          try {
            fs.mkdirSync(path.join(__dirname, '..', 'data'), { recursive: true });
            fs.writeFileSync(path.join(__dirname, '..', 'data', 'owner-password.txt'), pw);
          } catch (err) {
            console.error('Could not update owner-password.txt:', err.message);
          }
          store.save();
          send(ws, 'admin:ok', { message: 'Your password has been changed' });
          break;
        }
        case 'broadcast':
          broadcast('chat', {
            channel: 'global',
            msg: { t: Date.now(), from: '📢 SERVER', skin: null, text: clean(String(msg.text || '').slice(0, 300)), owner: true, system: true }
          });
          send(ws, 'admin:ok', { message: 'Broadcast sent' });
          break;
      }
      break;
    }

    default:
      break;
  }
}

app.post('/api/register', (req, res) => {
  const username = String(req.body.username || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const grade = req.body.grade | 0;
  if (!/^[a-z0-9_]{3,16}$/.test(username)) {
    return res.status(400).json({ error: 'Username must be 3-16 letters, numbers or _' });
  }
  if (password.length < 4) return res.status(400).json({ error: 'Password must be at least 4 characters' });
  if (store.exists(username)) return res.status(400).json({ error: 'That username is taken' });
  const user = newUser(username, password, grade || 3);
  const token = crypto.randomBytes(24).toString('hex');
  sessions.set(token, username);
  res.json({ token, you: store.publicUser(user) });
});

app.post('/api/login', (req, res) => {
  const username = String(req.body.username || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const user = store.get(username);
  if (!user) return res.status(400).json({ error: 'Wrong username or password' });
  const ok = crypto.timingSafeEqual(Buffer.from(hash(password, user.salt)), Buffer.from(user.passHash));
  if (!ok) return res.status(400).json({ error: 'Wrong username or password' });
  if (user.banned) return res.status(403).json({ error: 'This account is banned' });
  const token = crypto.randomBytes(24).toString('hex');
  sessions.set(token, username);
  res.json({ token, you: store.publicUser(user) });
});

module.exports = server;

server.listen(PORT, () => {
  const actualPort = server.address().port;
  module.exports.port = actualPort;
  console.log(`Math Arena running → http://localhost:${actualPort}`);
  console.log(`Owner login → user: ${OWNER_NAME}  password: ${OWNER_PASSWORD}  (set OWNER_PASSWORD env to change)`);
});
