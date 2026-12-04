const SWORDS = [
  { id: 'sword_wood', name: 'Wooden Stick', emoji: '🪵', dmg: 8, price: 0, tier: 'starter' },
  { id: 'sword_stone', name: 'Stone Blade', emoji: '🗡️', dmg: 12, price: 150 },
  { id: 'sword_iron', name: 'Iron Sword', emoji: '⚔️', dmg: 17, price: 400 },
  { id: 'sword_gold', name: 'Golden Saber', emoji: '🥇', dmg: 22, price: 800 },
  { id: 'sword_diamond', name: 'Diamond Edge', emoji: '💎', dmg: 28, price: 1500 },
  { id: 'sword_laser', name: 'Laser Cutter', emoji: '🔦', dmg: 34, price: 2500 },
  { id: 'sword_void', name: 'Void Render', emoji: '🌀', dmg: 42, price: null, premium: 'bp' },
  { id: 'sword_owner', name: 'Owner\'s Excalibur', emoji: '👑', dmg: 99, price: null, owner: true }
];

const ARMORS = [
  { id: 'armor_none', name: 'No Armor', emoji: '👕', hp: 0, def: 0, price: 0, tier: 'starter' },
  { id: 'armor_cloth', name: 'Cloth Tunic', emoji: '🧣', hp: 10, def: 2, price: 120 },
  { id: 'armor_leather', name: 'Leather Vest', emoji: '🥋', hp: 20, def: 4, price: 350 },
  { id: 'armor_chain', name: 'Chainmail', emoji: '🛡️', hp: 35, def: 7, price: 700 },
  { id: 'armor_iron', name: 'Iron Plate', emoji: '🦺', hp: 50, def: 11, price: 1300 },
  { id: 'armor_diamond', name: 'Diamond Armor', emoji: '💠', hp: 70, def: 15, price: 2200 },
  { id: 'armor_dragon', name: 'Dragon Scale', emoji: '🐉', hp: 90, def: 20, price: null, premium: 'bp' },
  { id: 'armor_owner', name: 'Owner\'s Aegis', emoji: '👑', hp: 500, def: 50, price: null, owner: true }
];

const SKINS = [
  { id: 'skin_fox', name: 'Fox', emoji: '🦊', color: '#e8833a', price: 0, tier: 'starter' },
  { id: 'skin_panda', name: 'Panda', emoji: '🐼', color: '#3a4a58', price: 100 },
  { id: 'skin_frog', name: 'Frog', emoji: '🐸', color: '#4caf50', price: 150 },
  { id: 'skin_tiger', name: 'Tiger', emoji: '🐯', color: '#ff9800', price: 250 },
  { id: 'skin_alien', name: 'Alien', emoji: '👽', color: '#8bc34a', price: 400 },
  { id: 'skin_robot', name: 'Robot', emoji: '🤖', color: '#607d8b', price: 500 },
  { id: 'skin_wizard', name: 'Wizard', emoji: '🧙', color: '#673ab7', price: 750 },
  { id: 'skin_ninja', name: 'Ninja', emoji: '🥷', color: '#263238', price: 900 },
  { id: 'skin_dragon', name: 'Dragon', emoji: '🐲', color: '#e91e63', price: null, premium: 'bp' },
  { id: 'skin_phoenix', name: 'Phoenix', emoji: '🔥', color: '#ff5722', price: null, premium: 'bp' },
  { id: 'skin_alien_king', name: 'Alien King', emoji: '👑', color: '#00e5ff', price: null, owner: true }
];

const SHOP = { SWORDS, ARMORS, SKINS };

const ALL_ITEMS = [...SWORDS, ...ARMORS, ...SKINS];

const ITEM_KIND = {};
SWORDS.forEach((i) => (ITEM_KIND[i.id] = 'sword'));
ARMORS.forEach((i) => (ITEM_KIND[i.id] = 'armor'));
SKINS.forEach((i) => (ITEM_KIND[i.id] = 'skin'));

function getItem(id) {
  return ALL_ITEMS.find((i) => i.id === id) || null;
}

const STARTER_KIT = ['sword_wood', 'armor_none', 'skin_fox'];

const BP_TIERS = 30;
const BP_XP_PER_TIER = 100;
const BP_PREMIUM_PRICE = 500;

function bpReward(tier, premium) {
  const track = premium ? 'premium' : 'free';
  const every = tier % 5 === 0;
  if (premium) {
    if (tier === 30) return { kind: 'coins', amount: 1000, label: '1000 coins' };
    if (tier === 10) return { kind: 'item', id: 'skin_dragon', label: 'Dragon skin' };
    if (tier === 20) return { kind: 'item', id: 'armor_dragon', label: 'Dragon Scale armor' };
    if (tier === 28) return { kind: 'item', id: 'sword_void', label: 'Void Render sword' };
    if (every) return { kind: 'coins', amount: 200, label: '200 coins' };
    return { kind: 'coins', amount: 75, label: '75 coins' };
  }
  if (every) return { kind: 'coins', amount: 60, label: '60 coins' };
  return { kind: 'coins', amount: 20, label: '20 coins' };
}

module.exports = { SHOP, getItem, ITEM_KIND, STARTER_KIT, BP_TIERS, BP_XP_PER_TIER, BP_PREMIUM_PRICE, bpReward };
