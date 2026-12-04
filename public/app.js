const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

let token = sessionStorage.getItem('ma_token') || localStorage.getItem('ma_token') || null;
let me = null;
let ws = null;
let shop = null;
let bpConfig = { tiers: 30, xpPerTier: 100, premiumPrice: 500 };
let currentRoom = null;
let lastBattle = null;
let regMode = false;
let regGrade = 3;

const show = (id) => $(id).classList.remove('hidden');
const hide = (id) => $(id).classList.add('hidden');

let toastTimer = null;
function toast(text) {
  const t = $('toast');
  t.textContent = text;
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), 3000);
}

function wsSend(type, data = {}) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type, ...data }));
}

function switchPanel(name) {
  document.querySelectorAll('.panel').forEach((p) => p.classList.remove('active'));
  document.querySelectorAll('.nav-btn[data-screen]').forEach((b) => b.classList.toggle('active', b.dataset.screen === name));
  $('panel-' + name).classList.add('active');
}

document.querySelectorAll('.nav-btn[data-screen]').forEach((b) =>
  b.addEventListener('click', () => {
    if (b.dataset.screen === 'lobby' && currentRoom) {
      leaveRoom();
    }
    switchPanel(b.dataset.screen);
  })
);

$('btn-logout').addEventListener('click', () => {
  sessionStorage.removeItem('ma_token');
  localStorage.removeItem('ma_token');
  location.reload();
});

/* ================= AUTH ================= */

for (let g = 1; g <= 7; g++) {
  const b = el('button', 'grade-pick', 'Grade ' + g);
  b.addEventListener('click', () => {
    regGrade = g;
    document.querySelectorAll('.grade-pick').forEach((x) => x.classList.remove('selected'));
    b.classList.add('selected');
  });
  $('grade-picks').appendChild(b);
}

$('tab-login').addEventListener('click', () => setAuthMode(false));
$('tab-register').addEventListener('click', () => setAuthMode(true));

function setAuthMode(register) {
  regMode = register;
  $('tab-login').classList.toggle('active', !register);
  $('tab-register').classList.toggle('active', register);
  $('grade-row').classList.toggle('hidden', !register);
  $('auth-submit').textContent = register ? 'Create account & play' : 'Log in';
  hide('auth-error');
}

$('auth-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  hide('auth-error');
  const body = {
    username: $('auth-username').value.trim(),
    password: $('auth-password').value
  };
  if (regMode) body.grade = regGrade;
  try {
    const res = await fetch('/api/' + (regMode ? 'register' : 'login'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Something went wrong');
    token = data.token;
    sessionStorage.setItem('ma_token', token);
    localStorage.setItem('ma_token', token);
    startGame();
  } catch (err) {
    $('auth-error').textContent = err.message;
    show('auth-error');
  }
});

/* ================= WEBSOCKET ================= */

function connect() {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);

  ws.onopen = () => wsSend('auth', { token });

  ws.onmessage = (e) => {
    let msg;
    try { msg = JSON.parse(e.data); } catch { return; }
    handleServer(msg);
  };

  ws.onclose = () => {
    if (me) setTimeout(connect, 1500);
  };
}

function handleServer(msg) {
  switch (msg.type) {
    case 'auth:ok':
      me = msg.you;
      shop = msg.shop;
      bpConfig = msg.bpConfig;
      renderMe();
      renderLobbyRooms(msg.rooms);
      renderOnline(msg.online);
      renderShop();
      renderInventory();
      renderBattlePass();
      document.querySelector('.owner-only').classList.toggle('hidden', !me.isOwner);
      $('screen-auth').classList.remove('active');
      $('screen-game').classList.add('active');
      switchPanel('lobby');
      break;

    case 'auth:error':
      toast(msg.error);
      token = null;
      sessionStorage.removeItem('ma_token');
      localStorage.removeItem('ma_token');
      break;

    case 'error':
      toast(msg.message);
      break;

    case 'you:update':
      me = msg.you;
      renderMe();
      renderInventory();
      renderBattlePass();
      break;

    case 'profile:ok':
      me = msg.you;
      break;

    case 'presence':
      renderOnline(msg.online);
      break;

    case 'lobby:rooms':
      renderLobbyRooms(msg.rooms);
      break;

    case 'room:joined':
      currentRoom = msg.room;
      renderRoom();
      switchPanel('room');
      break;

    case 'room:update':
      if (currentRoom && msg.room.id === currentRoom.id) {
        currentRoom = msg.room;
        renderRoom();
        if (!currentRoom.inBattle && $('panel-battle').classList.contains('active')) {
          switchPanel('room');
        }
      }
      break;

    case 'room:left':
      currentRoom = null;
      switchPanel('lobby');
      break;

    case 'battle:started':
    case 'battle:state':
      if (msg.battle) {
        lastBattle = msg.battle;
        renderBattle(msg.battle);
        switchPanel('battle');
      }
      break;

    case 'chat':
      addChat(msg.channel === 'room' ? 'room-chat-log' : 'chat-log', msg.msg);
      break;

    case 'shop:bought':
      me = msg.you;
      renderMe();
      renderInventory();
      renderShop();
      toast('Bought! Check your inventory 🎒');
      break;

    case 'inventory:ok':
      me = msg.you;
      renderMe();
      renderInventory();
      break;

    case 'bp:ok':
      me = msg.you;
      renderMe();
      renderBattlePass();
      toast('Premium Battle Pass unlocked! 🎫');
      break;

    case 'bp:claimed':
      me = msg.you;
      renderMe();
      renderBattlePass();
      toast(`Tier ${msg.tier} reward: ${msg.reward.label} 🎁`);
      break;

    case 'admin:users':
      renderAdminUsers(msg.users);
      break;

    case 'admin:ok':
      $('admin-msg').textContent = msg.message;
      toast(msg.message);
      break;

    case 'banned':
      toast('You have been banned by the owner');
      setTimeout(() => location.reload(), 1500);
      break;

    case 'voice:joined':
      voiceJoined(msg.members);
      break;

    case 'voice:members':
      voiceMembersChanged(msg.members, msg.joined, msg.left);
      break;

    case 'voice:peer-joined':
      voicePeerJoined(msg.peer);
      break;

    case 'voice:signal':
      voiceSignal(msg.from, msg.data);
      break;

    case 'voice:muted':
      setVoiceStatus(`${msg.name} ${msg.muted ? 'muted 🤐' : 'unmuted 🎙️'}`);
      break;
  }
}

/* ================= RENDER ================= */

function skinOf(id) {
  return shop ? shop.SKINS.find((s) => s.id === id) : null;
}

function renderMe() {
  const skin = skinOf(me.equipped.skin);
  const chip = $('me-chip');
  chip.innerHTML = '';
  chip.appendChild(el('span', 'avatar-mini', skin ? skin.emoji : '🙂'));
  chip.appendChild(el('span', '', `${me.username}${me.isOwner ? ' (owner)' : ''} `));
  const lvl = el('b', '', `Lv.${me.isOwner ? 99 : me.level}`);
  chip.appendChild(lvl);
  chip.appendChild(el('span', '', ` 💰 ${me.isOwner ? '∞' : me.coins}`));
}

function renderOnline(names) {
  $('online-list').textContent = names.join(', ') || 'nobody yet';
}

function renderLobbyRooms(rooms) {
  const list = $('rooms-list');
  list.innerHTML = '';
  if (!rooms.length) {
    list.appendChild(el('div', 'room-empty', 'No open rooms — create one or fight a bot!'));
    return;
  }
  rooms.forEach((r) => {
    const row = el('div', 'room-row');
    row.appendChild(el('span', '', r.inBattle ? '⚔️' : '🟢'));
    row.appendChild(el('div', 'grow', `${r.name} — ${r.members.length}/2 (${r.members.join(', ')})`));
    const btn = el('button', 'btn small primary', r.inBattle ? 'In battle' : 'Join');
    btn.disabled = r.inBattle || r.members.length >= 2;
    btn.addEventListener('click', () => wsSend('room:join', { roomId: r.id }));
    row.appendChild(btn);
    list.appendChild(row);
  });
}

function memberChip(m) {
  const chip = el('div', 'member-chip');
  const skin = skinOf(m.skin || 'skin_fox');
  chip.appendChild(el('span', 'avatar', skin ? skin.emoji : (m.username || '').includes('Bot') ? '🤖' : '🙂'));
  const info = el('div');
  info.appendChild(el('div', '', `${m.username}${m.isOwner ? ' (owner)' : ''}`));
  info.appendChild(el('div', 'sub', `Lv.${m.level} · ${m.wins}W / ${m.losses}L`));
  chip.appendChild(info);
  return chip;
}

function renderRoom() {
  if (!currentRoom) return;
  const r = currentRoom;
  $('room-title').textContent = r.mode === 'practice' ? '🤖 Practice vs MathBot' : r.name;
  const members = $('room-members');
  members.innerHTML = '';
  r.members.forEach((m) => members.appendChild(memberChip(m)));
  const canStart = r.host === me.username && r.members.length >= 2 && !r.inBattle;
  $('btn-start-battle').classList.toggle('hidden', !canStart);
  $('btn-start-battle').textContent = r.mode === 'practice' ? '⚔️ START BATTLE' : '⚔️ START BATTLE (2 players)';
  $('btn-voice').classList.toggle('hidden', voiceActive);
  $('btn-ptt').classList.toggle('hidden', !voiceActive);
}

/* ================= ROOM ACTIONS ================= */

$('btn-create-room').addEventListener('click', () => wsSend('room:create', { mode: 'pvp' }));
$('btn-practice').addEventListener('click', () => wsSend('room:create', { mode: 'practice' }));
$('btn-leave-room').addEventListener('click', () => leaveRoom());

function leaveRoom() {
  if (!currentRoom) return;
  if (voiceActive) leaveVoice();
  wsSend('room:leave', { roomId: currentRoom.id });
  currentRoom = null;
  switchPanel('lobby');
}

$('btn-start-battle').addEventListener('click', () => {
  if (currentRoom) wsSend('battle:start', { roomId: currentRoom.id });
});

/* ================= CHAT ================= */

function addChat(logId, msg) {
  const log = $(logId);
  if (!log) return;
  const row = el('div', 'chat-msg' + (msg.owner ? ' owner' : '') + (msg.system ? ' system' : ''));
  const skinEmoji = msg.skin ? msg.skin.emoji : '📢';
  row.appendChild(el('span', 'who', msg.system ? '' : `${skinEmoji} ${msg.from}${msg.owner ? ' (owner)' : ''}:`));
  row.appendChild(el('span', '', ' ' + msg.text));
  log.appendChild(row);
  log.scrollTop = log.scrollHeight;
  if (log.children.length > 200) log.removeChild(log.firstChild);
}

$('chat-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $('chat-input');
  if (input.value.trim()) wsSend('chat', { channel: 'global', text: input.value });
  input.value = '';
});

$('room-chat-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $('room-chat-input');
  if (input.value.trim() && currentRoom) {
    wsSend('chat', { channel: 'room', roomId: currentRoom.id, text: input.value });
  }
  input.value = '';
});

/* ================= BATTLE ================= */

$('battle-choices').addEventListener('click', (e) => {
  const choice = e.target.closest('.choice');
  if (!choice) return;
  answer(choice.dataset.val);
});

$('fraction-form').addEventListener('submit', (e) => {
  e.preventDefault();
  answer($('fraction-input').value);
  $('fraction-input').value = '';
});

function answer(value) {
  if (!lastBattle || !currentRoom) return;
  wsSend('battle:answer', { roomId: currentRoom.id, answer: value });
  $('battle-choices').classList.add('hidden');
  $('battle-fraction').classList.add('hidden');
}

function renderBattle(b) {
  const my = b.players.find((p) => p.username === me.username) || b.players[0];
  const them = b.players.find((p) => p !== my);
  const mySkin = skinOf(me.equipped.skin);
  const theirSkin = them && them.username && them.username.includes('Bot') ? { emoji: '🤖' } : them && them.skin ? them.skin : { emoji: '🙂' };

  $('battle-my-avatar').textContent = mySkin ? mySkin.emoji : '🙂';
  $('battle-my-name').textContent = `${my.username}${my.isOwner ? ' (owner)' : ''} (you)`;
  $('battle-their-avatar').textContent = theirSkin ? theirSkin.emoji : '🙂';
  $('battle-their-name').textContent = them ? them.username : '?';

  const setHp = (elId, elText, p) => {
    const pct = Math.max(0, (p.hp / p.maxHp) * 100);
    $(elId).style.width = pct + '%';
    $(elText).textContent = `${Math.max(0, p.hp)} / ${p.maxHp} HP`;
  };
  setHp('battle-my-hp', 'battle-my-hp-text', my);
  if (them) setHp('battle-their-hp', 'battle-their-hp-text', them);

  const log = $('battle-log');
  log.innerHTML = '';
  b.log.forEach((l) => {
    const row = el('div', '', l.text);
    if (l.t === 'hit') row.style.color = '#ffb14d';
    if (l.t === 'miss') row.style.color = '#ff7d7d';
    log.appendChild(row);
  });
  log.scrollTop = log.scrollHeight;

  hide('battle-question');
  hide('battle-choices');
  hide('battle-fraction');
  hide('battle-waiting');
  hide('battle-result');

  if (b.winner) {
    $('battle-turn-label').textContent = '🏆 ' + b.winner + ' wins!';
    const result = $('battle-result');
    const iWon = b.winner === me.username;
    result.textContent = iWon ? '🎉 VICTORY! +coins +XP' : '💀 Defeat… try again!';
    result.style.color = iWon ? 'var(--good)' : 'var(--bad)';
    show('battle-result');
    if (currentRoom && currentRoom.host === me.username) {
      const again = el('button', 'btn primary big', '🔄 REMATCH');
      again.addEventListener('click', () => wsSend('battle:rematch', { roomId: currentRoom.id }));
      result.appendChild(el('br'));
      result.appendChild(again);
    }
    return;
  }

  const isMyTurn = b.players[b.turn].username === me.username;
  const iAmPlayer = b.players.some((p) => p.username === me.username);

  if (!iAmPlayer) {
    $('battle-turn-label').textContent = '👀 Watching battle';
    return;
  }

  if (isMyTurn && b.question && !b.answered) {
    const secsLeft = Math.max(0, Math.round((b.turnEndsAt - Date.now()) / 1000));
    $('battle-turn-label').textContent = `⚔️ YOUR TURN — attack! (${secsLeft}s)`;
    $('battle-question').textContent = b.question.q;
    show('battle-question');
    if (b.question.choices && b.question.choices.length) {
      const box = $('battle-choices');
      box.innerHTML = '';
      b.question.choices.forEach((c) => {
        const btn = el('button', 'choice', String(c));
        btn.dataset.val = String(c);
        box.appendChild(btn);
      });
      show('battle-choices');
    } else {
      show('battle-fraction');
    }
  } else if (isMyTurn && b.answered) {
    $('battle-turn-label').textContent = '✅ Answered — next round…';
  } else {
    $('battle-turn-label').textContent = '🛡️ ' + b.players[b.turn].username + "'s turn…";
    show('battle-waiting');
  }
}

/* ================= SHOP / INVENTORY ================= */

function itemCard(item, mode, kind) {
  const card = el('div', 'item-card');
  const owned = me.inventory.includes(item.id);
  const equipped = me.equipped[kind] === item.id;

  if (equipped) card.classList.add('equipped');
  else if (owned) card.classList.add('owned');
  if (item.owner && !me.isOwner) card.classList.add('locked');

  card.appendChild(el('div', 'item-emoji', item.emoji));
  card.appendChild(el('div', 'item-name', item.name + (item.owner ? ' 👑' : '')));
  const stat = item.dmg !== undefined ? `⚔️ +${item.dmg} damage` : item.hp !== undefined ? `🛡️ +${item.hp} HP · +${item.def} shield` : `😎 ${kind === 'skin' ? 'avatar skin' : ''}`;
  card.appendChild(el('div', 'item-stat', stat));

  if (mode === 'shop') {
    if (owned) {
      card.appendChild(el('div', 'item-price', '✔ Owned'));
    } else if (item.premium === 'bp') {
      card.appendChild(el('div', 'item-price', '🎫 Battle Pass only'));
    } else if (item.owner && !me.isOwner) {
      card.appendChild(el('div', 'item-price', '👑 Owner only'));
    } else {
      card.appendChild(el('div', 'item-price', me.isOwner ? '💰 Free for owner' : `💰 ${item.price}`));
      const buy = el('button', 'btn small primary', 'Buy');
      buy.addEventListener('click', () => wsSend('shop:buy', { itemId: item.id }));
      card.appendChild(buy);
    }
  } else {
    if (!owned) {
      card.appendChild(el('div', 'item-price', '🔒 Not owned'));
    } else if (equipped) {
      card.appendChild(el('div', 'item-price', '✔ Equipped'));
    } else {
      const eq = el('button', 'btn small primary', 'Equip');
      eq.addEventListener('click', () => wsSend('inventory:equip', { itemId: item.id }));
      card.appendChild(eq);
    }
  }
  return card;
}

function renderShop() {
  if (!shop) return;
  const boxes = { sword: 'shop-swords', armor: 'shop-armors', skin: 'shop-skins' };
  for (const [kind, boxId] of Object.entries(boxes)) {
    const box = $(boxId);
    box.innerHTML = '';
    shop[kind.toUpperCase() + 'S'].forEach((item) => box.appendChild(itemCard(item, 'shop', kind)));
  }
}

function renderInventory() {
  if (!shop) return;
  const boxes = { sword: 'inv-swords', armor: 'inv-armors', skin: 'inv-skins' };
  for (const [kind, boxId] of Object.entries(boxes)) {
    const box = $(boxId);
    box.innerHTML = '';
    shop[kind.toUpperCase() + 'S']
      .filter((item) => me.inventory.includes(item.id))
      .forEach((item) => box.appendChild(itemCard(item, 'inv', kind)));
  }
}

/* ================= BATTLE PASS ================= */

function renderBattlePass() {
  const bp = me.battlePass;
  const status = $('bp-status');
  status.innerHTML = '';
  status.appendChild(el('div', '', bp.premium || me.isOwner ? '🎫 PREMIUM PASS ACTIVE' : '🎫 Free pass'));
  const tierNow = me.isOwner ? bpConfig.tiers : Math.min(bpConfig.tiers, Math.floor((bp.xp || 0) / bpConfig.xpPerTier));
  status.appendChild(el('div', 'muted', `Tier ${tierNow} / ${bpConfig.tiers} · ${me.isOwner ? '∞' : bp.xp || 0} BP XP (earn 100 per battle win)`));

  const buyBtn = $('btn-buy-premium');
  if (!bp.premium && !me.isOwner) {
    buyBtn.classList.remove('hidden');
    buyBtn.textContent = `Unlock Premium — 💰 ${bpConfig.premiumPrice} coins`;
  } else {
    buyBtn.classList.add('hidden');
  }

  const tiers = $('bp-tiers');
  tiers.innerHTML = '';
  for (let t = 1; t <= bpConfig.tiers; t++) {
    const claimed = (bp.claimed || []).includes(String(t));
    const reached = tierNow >= t;
    const reward = bpRewardLocal(t, true);
    const premiumOk = bp.premium || me.isOwner;
    const canClaim = reached && !claimed && (premiumOk || t % 5 === 0);
    const card = el('div', 'bp-tier' + (premiumOk ? ' premium' : '') + (reached ? ' done' : ''));
    card.appendChild(el('div', 'tier-num', 'Tier ' + t));
    card.appendChild(el('div', '', reward.label));
    card.appendChild(el('div', 'muted', reached ? (claimed ? '✔ Claimed' : canClaim ? 'Ready!' : '🎫 Premium') : `🔒 ${t - tierNow} more wins`));
    if (canClaim) {
      const btn = el('button', 'btn small primary claim', 'Claim');
      btn.addEventListener('click', () => wsSend('bp:claim', { tier: t }));
      card.appendChild(btn);
    }
    tiers.appendChild(card);
  }
}

function bpRewardLocal(tier, premium) {
  if (tier === 30) return { kind: 'coins', label: '💰 1000 coins' };
  if (tier === 10) return { kind: 'item', label: '😎 Dragon skin' };
  if (tier === 20) return { kind: 'item', label: '🛡️ Dragon Scale armor' };
  if (tier === 28) return { kind: 'item', label: '🌀 Void Render sword' };
  if (tier % 5 === 0) return { kind: 'coins', label: '💰 200 coins' };
  return { kind: 'coins', label: '💰 75 coins' };
}

$('btn-buy-premium').addEventListener('click', () => wsSend('bp:buy-premium'));

/* ================= ADMIN ================= */

$('btn-admin-refresh').addEventListener('click', () => wsSend('admin', { action: 'list-users' }));

function renderAdminUsers(users) {
  const box = $('admin-users');
  box.innerHTML = '';
  users.forEach((u) => {
    const row = el('div', 'admin-row');
    row.appendChild(el('span', 'grow', `${u.username}${u.isOwner ? ' (owner)' : ''} — Lv.${u.level} · 💰${u.coins} · ${u.wins}W/${u.losses}L${u.banned ? ' · 🔒 BANNED' : ''}${u.premium ? ' · 🎫' : ''}`));
    if (!u.isOwner) {
      const give = el('button', 'btn small', '+1000💰');
      give.addEventListener('click', () => wsSend('admin', { action: 'give-coins', target: u.username, amount: 1000 }));
      const lvl = el('button', 'btn small', 'Set Lv.10');
      lvl.addEventListener('click', () => wsSend('admin', { action: 'set-level', target: u.username, amount: 10 }));
      const unlock = el('button', 'btn small', 'Unlock all');
      unlock.addEventListener('click', () => wsSend('admin', { action: 'unlock-all', target: u.username }));
      const prem = el('button', 'btn small', 'Give 🎫');
      prem.addEventListener('click', () => wsSend('admin', { action: 'give-premium', target: u.username }));
      const reset = el('button', 'btn small', 'Reset pw');
      reset.addEventListener('click', () => wsSend('admin', { action: 'reset-password', target: u.username, password: 'school123' }));
      row.appendChild(give); row.appendChild(lvl); row.appendChild(unlock); row.appendChild(prem); row.appendChild(reset);
      if (u.banned) {
        const unban = el('button', 'btn small primary', 'Unban');
        unban.addEventListener('click', () => wsSend('admin', { action: 'unban', target: u.username }));
        row.appendChild(unban);
      } else {
        const ban = el('button', 'btn small danger', 'Ban');
        ban.addEventListener('click', () => wsSend('admin', { action: 'ban', target: u.username }));
        row.appendChild(ban);
        const del = el('button', 'btn small danger', 'Delete');
        del.addEventListener('click', () => wsSend('admin', { action: 'delete-user', target: u.username }));
        row.appendChild(del);
      }
    }
    box.appendChild(row);
  });
}

$('broadcast-form').addEventListener('submit', (e) => {
  e.preventDefault();
  wsSend('admin', { action: 'broadcast', text: $('broadcast-input').value });
  $('broadcast-input').value = '';
});

$('owner-pw-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const pw = $('owner-pw-input').value;
  if (pw.length < 4) return toast('Password must be at least 4 characters');
  wsSend('admin', { action: 'set-own-password', password: pw });
  $('owner-pw-input').value = '';
});

/* ================= VOICE (WebRTC push-to-talk) ================= */

let voiceActive = false;
let localStream = null;
let peers = {}; // name -> RTCPeerConnection
let voiceRoomId = null;

function setVoiceStatus(text) {
  if ($('panel-battle').classList.contains('active')) $('battle-voice-status').textContent = text;
  else $('voice-status').textContent = text;
}

function pttButtons() {
  return [$('btn-ptt'), $('btn-ptt-battle')];
}

$('btn-voice').addEventListener('click', async () => {
  if (!currentRoom) return;
  try {
    localStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    localStream.getAudioTracks().forEach((t) => (t.enabled = false));
    voiceActive = true;
    voiceRoomId = currentRoom.id;
    wsSend('voice:join', { roomId: voiceRoomId });
    pttButtons().forEach((b) => b.classList.remove('hidden'));
    $('btn-voice').classList.add('hidden');
    setVoiceStatus('Voice on — push-to-talk (muted until you hold the button)');
    setupPTT();
  } catch (err) {
    toast('Microphone blocked — allow mic access in your browser');
  }
});

function leaveVoice() {
  for (const name of Object.keys(peers)) {
    try { peers[name].close(); } catch {}
  }
  peers = {};
  if (localStream) {
    localStream.getTracks().forEach((t) => t.stop());
    localStream = null;
  }
  if (voiceRoomId) wsSend('voice:leave', { roomId: voiceRoomId });
  voiceActive = false;
  voiceRoomId = null;
  pttButtons().forEach((b) => b.classList.add('hidden'));
  if (currentRoom) $('btn-voice').classList.remove('hidden');
  setVoiceStatus('');
}

function createPeer(peerName, isInitiator) {
  if (peers[peerName]) return peers[peerName];
  const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
  localStream.getTracks().forEach((t) => pc.addTrack(t, localStream));
  pc.onicecandidate = (e) => {
    if (e.candidate) wsSend('voice:signal', { to: peerName, data: { ice: e.candidate } });
  };
  pc.ontrack = (e) => {
    const audio = document.getElementById('voice-audio-' + peerName) || document.createElement('audio');
    audio.id = 'voice-audio-' + peerName;
    audio.srcObject = e.streams[0];
    audio.autoplay = true;
    document.body.appendChild(audio);
  };
  peers[peerName] = pc;
  if (isInitiator) {
    pc.onnegotiationneeded = async () => {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      wsSend('voice:signal', { to: peerName, data: { offer } });
    };
  }
  return pc;
}

function voiceJoined(members) {
  members.forEach((m) => {
    if (m !== me.username && localStream) createPeer(m, me.username > m);
  });
}

function voiceMembersChanged(members, joined, left) {
  if (joined && joined !== me.username && localStream && !peers[joined]) {
    createPeer(joined, me.username > joined);
  }
  if (left && peers[left]) {
    try { peers[left].close(); } catch {}
    delete peers[left];
    const audio = document.getElementById('voice-audio-' + left);
    if (audio) audio.remove();
  }
  setVoiceStatus(`🎙️ In voice with: ${members.filter((m) => m !== me.username).join(', ') || 'nobody yet'}`);
}

function voicePeerJoined(peer) {
  if (localStream && !peers[peer]) createPeer(peer, me.username > peer);
}

async function voiceSignal(from, data) {
  if (!localStream) return;
  const pc = createPeer(from, false);
  try {
    if (data.offer) {
      await pc.setRemoteDescription(new RTCSessionDescription(data.offer));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      wsSend('voice:signal', { to: from, data: { answer } });
    } else if (data.answer) {
      if (pc.signalingState !== 'stable') {
        await pc.setRemoteDescription(new RTCSessionDescription(data.answer));
      }
    } else if (data.ice) {
      await pc.addIceCandidate(new RTCIceCandidate(data.ice));
    }
  } catch (err) {
    console.warn('voice signal error', err);
  }
}

function setupPTT() {
  pttButtons().forEach((btn) => {
    if (!btn) return;
    const press = () => {
      if (!localStream) return;
      localStream.getAudioTracks().forEach((t) => (t.enabled = true));
      wsSend('voice:mute', { muted: false });
      btn.textContent = '🔊 TALKING…';
    };
    const release = () => {
      if (!localStream) return;
      localStream.getAudioTracks().forEach((t) => (t.enabled = false));
      wsSend('voice:mute', { muted: true });
      btn.textContent = '🎤 HOLD TO TALK';
    };
    btn.onmousedown = press;
    btn.onmouseup = release;
    btn.onmouseleave = release;
    btn.ontouchstart = (e) => { e.preventDefault(); press(); };
    btn.ontouchend = release;
  });
}

/* ================= START ================= */

if (token) {
  startGame();
} else {
  setAuthMode(false);
}

function startGame() {
  $('screen-auth').classList.remove('active');
  $('screen-game').classList.add('active');
  connect();
}
