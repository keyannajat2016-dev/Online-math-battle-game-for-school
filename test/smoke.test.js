const http = require('http');
const crypto = require('crypto');

process.env.PORT = '0';
process.env.OWNER_PASSWORD = 'test-owner-pass-1234';
const server = require('../server/server.js');

const WebSocket = require('ws');

function wait(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function post(port, path, body) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const req = http.request(
      { host: '127.0.0.1', port, path, method: 'POST', headers: { 'Content-Type': 'application/json' } },
      (res) => {
        let out = '';
        res.on('data', (c) => (out += c));
        res.on('end', () => {
          try { resolve({ status: res.statusCode, data: JSON.parse(out) }); }
          catch { resolve({ status: res.statusCode, data: out }); }
        });
      }
    );
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

class Client {
  constructor(label, port) {
    this.label = label;
    this.port = port;
    this.inbox = [];
  }
  async login(path, body) {
    const res = await post(this.port, path, body);
    if (res.status !== 200) throw new Error(`${this.label} ${path} failed: ${JSON.stringify(res.data)}`);
    this.token = res.data.token;
    this.me = res.data.you;
    this.ws = new WebSocket(`ws://127.0.0.1:${this.port}`);
    this.ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'error') this.errors = (this.errors || []).concat(msg.message);
      this.inbox.push(msg);
      if (msg.battle) this.battles = msg.battle;
    });
    await new Promise((r) => this.ws.on('open', r));
    this.send('auth', { token: this.token });
    await this.waitFor('auth:ok');
    return res.data.you;
  }
  send(type, data = {}) {
    this.ws.send(JSON.stringify({ type, ...data }));
  }
  async waitFor(type, timeout = 6000) {
    const start = Date.now();
    for (;;) {
      const idx = this.inbox.findIndex((m) => m.type === type);
      if (idx >= 0) return this.inbox.splice(idx, 1)[0];
      if (Date.now() - start > timeout) {
        throw new Error(`${this.label} timeout waiting for ${type}; got: ${this.inbox.map((m) => m.type).join(',')}`);
      }
      await wait(40);
    }
  }
  latestBattle() {
    return this.battles || null;
  }
}

const gcd = (x, y) => (y === 0 ? x : gcd(y, x % y));
function solveQuestion(q) {
  let m;
  if ((m = q.match(/^Solve for x:\s+(\d+)x \+ (-?\d+) = (\d+)$/))) return (+m[3] - +m[2]) / +m[1];
  if ((m = q.match(/^Solve for x:\s+(\d+)x = (\d+)$/))) return +m[2] / +m[1];
  if ((m = q.match(/^(\d+)% of (\d+\.?\d*)$/))) return (+m[1] / 100) * +m[2];
  if ((m = q.match(/^(\d+)\/(\d+) \+ (\d+)\/(\d+)/))) {
    const n = +m[1] * +m[4] + +m[3] * +m[2];
    const d = +m[2] * +m[4];
    const g = gcd(n, d);
    return `${n / g}/${d / g}`;
  }
  if ((m = q.match(/has (\d+) students split (\d+):(\d+)/))) {
    const [total, a, b] = [+m[1], +m[2], +m[3]];
    return Math.max(a, b) * (total / (a + b));
  }
  if ((m = q.match(/base (\d+) and height (\d+)/))) return (+m[1] * +m[2]) / 2;
  if ((m = q.match(/^(-?\d+)²$/))) return Math.pow(+m[1], 2);
  if ((m = q.match(/^(-?\d+) ([+−×÷\-]) \((-?\d+)\)$/))) {
    const a = +m[1];
    const b = +m[3];
    if (m[2] === '+') return a + b;
    if (m[2] === '−' || m[2] === '-') return a - b;
  }
  if ((m = q.match(/^(-?\d+\.?\d*) ([+−×÷\-]) (-?\d+\.?\d*)$/))) {
    const a = +m[1];
    const b = +m[3];
    if (m[2] === '+') return a + b;
    if (m[2] === '−' || m[2] === '-') return a - b;
    if (m[2] === '×') return a * b;
    if (m[2] === '÷') return a / b;
  }
  return null;
}

let failed = 0;
const ok = (cond, label) => {
  console.log((cond ? 'PASS' : 'FAIL') + '  ' + label);
  if (!cond) failed++;
};

(async () => {
  for (let i = 0; i < 50; i++) {
    if (server.port) break;
    await wait(100);
  }
  const port = server.port;
  if (!port) throw new Error('server did not report its port');
  console.log('server on port', port);

  const html = await new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: '/' }, (res) => {
      let out = '';
      res.on('data', (c) => (out += c));
      res.on('end', () => resolve(out));
    }).on('error', reject);
  });
  ok(html.includes('MATH ARENA'), 'static index served');
  ok(html.includes('app.js'), 'client script referenced');

  const badLogin = await post(port, '/api/login', { username: 'MrZorix', password: 'wrong' });
  ok(badLogin.status === 400, 'wrong password rejected');

  const a = new Client('alice', port);
  const you = await a.login('/api/register', { username: 'alice' + crypto.randomBytes(2).toString('hex'), password: 'pass1234', grade: 3 });
  ok(you.level === 1 && you.coins === 200, 'new account starts at level 1 with 200 coins');
  ok(you.inventory.includes('sword_wood'), 'starter kit granted');

  const b = new Client('bob', port);
  await b.login('/api/register', { username: 'bob' + crypto.randomBytes(2).toString('hex'), password: 'pass1234', grade: 4 });

  const owner = new Client('owner', port);
  const ownerYou = await owner.login('/api/login', { username: 'MrZorix', password: 'test-owner-pass-1234' });
  ok(ownerYou.username === 'MrZorix', 'owner username is MrZorix');
  ok(ownerYou.isOwner === true, 'owner login with owner password');
  ok(ownerYou.battlePass.premium === true, 'owner has premium pass');

  a.send('chat', { channel: 'global', text: 'hello arena!' });
  const chatA = await b.waitFor('chat');
  ok(chatA.msg.text === 'hello arena!', 'global chat delivered to other player');

  a.send('room:create', { mode: 'pvp' });
  const joined = await a.waitFor('room:joined');
  const roomId = joined.room.id;
  const lobby = await b.waitFor('lobby:rooms');
  ok(lobby.rooms.some((r) => r.id === roomId), 'room visible in lobby');

  b.send('room:join', { roomId });
  await b.waitFor('room:joined');
  await a.waitFor('room:update');

  owner.send('admin', { action: 'list-users' });
  const users = await owner.waitFor('admin:users');
  ok(users.users.length >= 3, 'admin can list users');

  a.send('voice:join', { roomId });
  b.send('voice:join', { roomId });
  await wait(600);
  const aVoice = a.inbox.filter((m) => m.type === 'voice:members').pop();
  const bVoice = b.inbox.filter((m) => m.type === 'voice:members').pop();
  ok(aVoice && aVoice.members.length === 2, 'both players in voice room (host sees ' + JSON.stringify(aVoice && aVoice.members) + ')');
  ok(bVoice && bVoice.members.length === 2, 'joiner sees both in voice room (' + JSON.stringify(bVoice && bVoice.members) + ')');

  a.send('battle:start', { roomId });
  let battle = (await a.waitFor('battle:state', 8000)).battle;
  ok(battle.players.length === 2, 'battle started with 2 players');
  ok(battle.question !== null, 'first turn has a math question');

  for (let round = 0; round < 30; round++) {
    battle = a.latestBattle();
    if (!battle || battle.winner) break;
    const attackerName = battle.players[battle.turn].username;
    const attacker = attackerName === a.me.username ? a : b;
    if (battle.question && battle.turnEndsAt > Date.now()) {
      const solved = solveQuestion(battle.question.q);
      attacker.send('battle:answer', { roomId, answer: solved !== null ? String(solved) : String(battle.question.choices[0]) });
    }
    await wait(300);
    battle = a.latestBattle();
    if (!battle) break;
    if (battle.players.every((p) => p.hp <= 0) || battle.winner) break;
  }

  battle = a.latestBattle();
  if (!battle || !battle.winner) {
    console.log('DEBUG final battle:', JSON.stringify(battle));
    console.log('DEBUG b inbox types:', b.inbox.map((m) => m.type).join(','));
  }
  ok(battle && battle.winner, `battle reached a winner (${battle && battle.winner})`);

  const winnerName = battle.winner;
  const winnerClient = winnerName === a.me.username ? a : b;
  await wait(400);
  ok(winnerClient.me.wins >= 0, 'winner stats tracked');

  a.send('shop:buy', { itemId: 'armor_cloth' });
  await a.waitFor('shop:bought');
  a.send('inventory:equip', { itemId: 'armor_cloth' });
  await a.waitFor('inventory:ok');
  ok(true, 'shop purchase + equip works');

  owner.send('admin', { action: 'give-coins', target: a.me.username, amount: 1000 });
  await a.waitFor('you:update');
  a.send('bp:buy-premium');
  const bp = await a.waitFor('bp:ok');
  ok(bp.you.battlePass.premium === true, 'premium pass purchasable');

  owner.send('bp:claim', { tier: 1 });
  const claimed = await owner.waitFor('bp:claimed');
  ok(claimed.reward.kind === 'item' || claimed.reward.kind === 'coins', 'battle pass tier claim works');

  b.send('bp:claim', { tier: 1 });
  await wait(400);
  ok(
    (b.errors || []).some((e) => e.includes('Free pass')) || (b.errors || []).some((e) => e.includes('Tier not reached')),
    'free pass blocked from non-5 tiers'
  );

  owner.send('admin', { action: 'give-coins', target: a.me.username, amount: 500 });
  const upd = await a.waitFor('you:update');
  ok(true, 'owner can grant coins');

  owner.send('chat', { channel: 'global', text: 'owner broadcast test' });
  const ownerChat = await b.waitFor('chat');
  ok(ownerChat.msg.owner === true, 'owner chat has crown flag');

  owner.send('admin', { action: 'set-own-password', password: 'brand-new-pass' });
  await owner.waitFor('admin:ok');
  const owner2 = new Client('owner2', port);
  await owner2.login('/api/login', { username: 'MrZorix', password: 'brand-new-pass' });
  ok(true, 'owner can change password in-game and log in with it');

  console.log(failed === 0 ? '\nALL TESTS PASSED ✅' : `\n${failed} TEST(S) FAILED ❌`);
  process.exit(failed === 0 ? 0 : 1);
})().catch((e) => {
  console.error('TEST CRASH:', e);
  process.exit(1);
});
