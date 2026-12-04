const fs = require('fs');
const path = require('path');
const { BP_TIERS } = require('./items');

const DATA_DIR = path.join(__dirname, '..', 'data');
const USERS_FILE = path.join(DATA_DIR, 'users.json');

let users = {};
let saveTimer = null;

function load() {
  try {
    if (fs.existsSync(USERS_FILE)) {
      users = JSON.parse(fs.readFileSync(USERS_FILE, 'utf8'));
    }
  } catch (err) {
    console.error('Could not read users.json, starting fresh:', err.message);
    users = {};
  }
}

function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = USERS_FILE + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(users, null, 2));
      fs.renameSync(tmp, USERS_FILE);
    } catch (err) {
      console.error('Could not save users.json:', err.message);
    }
  }, 200);
}

function get(name) {
  return users[String(name).toLowerCase()] || null;
}

function exists(name) {
  return Boolean(get(name));
}

function create(name, record) {
  const key = String(name).toLowerCase();
  users[key] = record;
  save();
  return users[key];
}

function remove(name) {
  const key = String(name).toLowerCase();
  const ok = Boolean(users[key]);
  delete users[key];
  save();
  return ok;
}

function all() {
  return users;
}

function publicUser(u) {
  return {
    username: u.username,
    isOwner: Boolean(u.isOwner),
    coins: u.isOwner ? Infinity : u.coins,
    xp: u.xp,
    level: u.level,
    grade: u.grade,
    wins: u.wins,
    losses: u.losses,
    streak: u.streak || 0,
    inventory: u.inventory,
    equipped: u.equipped,
    battlePass: {
      premium: u.isOwner ? true : u.battlePass.premium,
      xp: u.isOwner ? Infinity : u.battlePass.xp,
      tier: u.isOwner ? BP_TIERS : u.battlePass.tier,
      claimed: u.battlePass.claimed
    },
    banned: Boolean(u.banned)
  };
}

const levelFromXp = (xp) => Math.floor(Math.sqrt(xp / 50)) + 1;
const xpForLevel = (level) => 50 * (level - 1) ** 2;

module.exports = { load, save, get, exists, create, remove, all, publicUser, levelFromXp, xpForLevel, BP_TIERS };
