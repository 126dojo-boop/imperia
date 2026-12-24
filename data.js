'use strict';
// ---- constants & game data ----
const HW = 32, HH = 16;          // half tile width / height in iso pixels
let N = 64;                      // map size in tiles (set for each game)
const MAP_SIZES = [{ n: 'პატარა (64×64)', N: 64 }, { n: 'საშუალო (96×96)', N: 96 }, { n: 'დიდი (128×128)', N: 128 }];
const RES = ['food', 'wood', 'stone', 'gold', 'iron'];
// peoples: each player belongs to one, with its own strength
const PEOPLES = [
  { n: 'მშენებლები', d: 'შენობები 30%-ით სწრაფად შენდება' },
  { n: 'მიწათმოქმედები', d: 'საკვები 15%-ით მეტი' },
  { n: 'მეომრები', d: 'ქვეითი და მსროლელი 12%-ით ძლიერად ურტყამს' },
  { n: 'მხედრები', d: 'ცხენოსანი და ტექნიკა 15%-ით ძლიერად ურტყამს' },
  { n: 'ზღვაოსნები', d: 'ხომალდები 20%-ით ძლიერია, თევზი 25%-ით მეტი' },
  { n: 'მეცნიერები', d: 'კვლევა და ეპოქის გადასვლა 30%-ით სწრაფად' },
];
const MAPS = ['შემთხვევითი', 'ველი', 'ტყე', 'ტბები', 'უდაბნო', 'მდინარე', 'ზღვა'];
const RESN = { food: 'საკვები', wood: 'ხე', stone: 'ქვა', gold: 'ოქრო', iron: 'რკინა' };
const COLORS = [
  { n: 'ლურჯი', c: '#2d6fe8', d: '#183f8f', l: '#86b5ff' },
  { n: 'წითელი', c: '#d9342b', d: '#7e1712', l: '#ff8c84' },
  { n: 'ყვითელი', c: '#f0b51e', d: '#8a6200', l: '#ffe08a' },
  { n: 'იისფერი', c: '#9043d6', d: '#4f1d80', l: '#d4a6ff' },
];
const EPOCHS = [
  { n: 'ქვის ხანა', cost: null, time: 0 },
  { n: 'ბრინჯაოს ხანა', cost: { food: 400, wood: 200 }, time: 20 },
  { n: 'შუა საუკუნეები', cost: { food: 700, wood: 300, gold: 200 }, time: 25 },
  { n: 'დენთის ხანა', cost: { food: 900, gold: 500, stone: 200 }, time: 30 },
  { n: 'თანამედროვე ხანა', cost: { food: 1100, gold: 800, stone: 400 }, time: 35 },
  { n: 'კოსმოსური ხანა', cost: { food: 1400, gold: 1100, stone: 600 }, time: 40 },
];
const DIFFS = [
  // first attack and the time between waves are in real seconds at any game speed; the first waves are small and grow
  // act: real seconds one order takes the computer (about 23, 43 and 100 orders a minute), sw: extra time to turn to another kind of job or place,
  // react: how long it takes to notice an attack on its base
  { n: 'მარტივი', workers: 12, army: 6, first: 900, wave: 200, w0: 4, wg: 2, tower: 0, act: 2.6, sw: 1.6, react: 5 },
  { n: 'საშუალო', workers: 20, army: 10, first: 600, wave: 140, w0: 6, wg: 3, tower: 1, act: 1.4, sw: 0.8, react: 3 },
  { n: 'რთული', workers: 28, army: 14, first: 360, wave: 100, w0: 8, wg: 4, tower: 2, act: 0.6, sw: 0.3, react: 1.5 },
];

const ROLES = {
  wrk: { hp: 40, atk: 3, arm: 0, rng: 0.85, spd: 1.7, cd: 1.2, sight: 6, cost: { food: 50 }, time: 9, pop: 1 },
  inf: { hp: 65, atk: 7, arm: 1, rng: 0.9, spd: 1.55, cd: 1.1, sight: 6, cost: { food: 50, wood: 25 }, time: 11, pop: 1 },
  rng: { hp: 42, atk: 6, arm: 0, rng: 5, spd: 1.45, cd: 1.6, sight: 7, cost: { food: 35, wood: 40 }, time: 12, pop: 1 },
  cav: { hp: 115, atk: 10, arm: 2, rng: 1.0, spd: 2.4, cd: 1.3, sight: 7, cost: { food: 80, gold: 50 }, time: 16, pop: 2 },
  sie: { hp: 90, atk: 28, arm: 1, rng: 7, spd: 0.95, cd: 4, sight: 8, cost: { wood: 140, gold: 100 }, time: 22, pop: 3, splash: 0.9 },
  prs: { hp: 45, atk: 0, arm: 0, rng: 4.5, spd: 1.4, cd: 1, sight: 7, cost: { food: 60, gold: 80 }, time: 16, pop: 1, heal: 6 },
  prp: { hp: 40, atk: 0, arm: 0, rng: 7, spd: 1.3, cd: 1, sight: 8, cost: { food: 100, gold: 200 }, time: 24, pop: 2, power: 1 },
  spy: { hp: 45, atk: 0, arm: 0, rng: 1, spd: 1.75, cd: 1, sight: 9, cost: { food: 60, gold: 120 }, time: 25, pop: 1 },
  hro: { hp: 320, atk: 14, arm: 3, rng: 1.0, spd: 1.8, cd: 1.0, sight: 8, cost: { food: 220, gold: 160 }, time: 30, pop: 2, hero: 1 },
  air: { hp: 150, atk: 13, arm: 1, rng: 4, spd: 3.4, cd: 1.1, sight: 9, cost: { wood: 120, gold: 120, iron: 80 }, time: 24, pop: 2, air: 1 },
  bmb: { hp: 230, atk: 36, arm: 2, rng: 0.9, spd: 2.5, cd: 3, sight: 8, cost: { wood: 160, gold: 160, iron: 140 }, time: 32, pop: 3, air: 1, splash: 1.3, groundOnly: 1 },
  trn: { hp: 260, atk: 0, arm: 2, rng: 0.9, spd: 1.8, cd: 2, sight: 7, cost: { wood: 150 }, time: 18, pop: 1, naval: 1, cargo: 10 },
  fsh: { hp: 70, atk: 0, arm: 0, rng: 0.9, spd: 1.9, cd: 2, sight: 6, cost: { wood: 60 }, time: 12, pop: 1, naval: 1 },
  nav: { hp: 210, atk: 9, arm: 1, rng: 5.5, spd: 1.75, cd: 1.8, sight: 8, cost: { wood: 130, gold: 40 }, time: 20, pop: 2, naval: 1 },
  pik: { hp: 70, atk: 6, arm: 1, rng: 1.1, spd: 1.5, cd: 1.2, sight: 6, cost: { food: 45, wood: 30 }, time: 11, pop: 1 },
  har: { hp: 95, atk: 7.5, arm: 1, rng: 4.5, spd: 2.5, cd: 1.5, sight: 8, cost: { food: 60, wood: 40, gold: 40 }, time: 16, pop: 2 },
  aa: { hp: 90, atk: 9, arm: 2, rng: 7, spd: 1.2, cd: 1.1, sight: 9, cost: { wood: 70, gold: 60, iron: 40 }, time: 20, pop: 2, aa: 1 },
  hel: { hp: 140, atk: 10, arm: 1, rng: 4.5, spd: 3.0, cd: 1.0, sight: 9, cost: { wood: 100, gold: 100, iron: 70 }, time: 24, pop: 2, air: 1, groundOnly: 1 },
  sub: { hp: 140, atk: 14, arm: 1, rng: 5, spd: 1.9, cd: 2.4, sight: 8, cost: { wood: 90, gold: 60, iron: 40 }, time: 22, pop: 2, naval: 1, shipOnly: 1 },
  bsh: { hp: 300, atk: 20, arm: 3, rng: 8, spd: 1.3, cd: 3.2, sight: 9, cost: { wood: 170, gold: 110 }, time: 32, pop: 4, naval: 1, splash: 1 },
  sft: { hp: 170, atk: 15, arm: 2, rng: 5, spd: 3.9, cd: 1.0, sight: 10, cost: { gold: 110, iron: 90, stone: 40 }, time: 26, pop: 2, air: 1 },
  scr: { hp: 420, atk: 32, arm: 4, rng: 6.5, spd: 1.6, cd: 3, sight: 10, cost: { wood: 120, gold: 220, iron: 200 }, time: 45, pop: 5, air: 1, splash: 1.4 },
};
const UNAMES = {
  wrk: ['მშრომელი', 'მშრომელი', 'მშრომელი', 'მშრომელი', 'მშრომელი', 'რობოტი-მშრომელი'],
  inf: ['კომბლოსანი', 'ხმალოსანი', 'ფარიანი მეომარი', 'ჰალებარდიერი', 'მოიერიშე', 'პლაზმის მცველი'],
  pik: ['შუბოსანი', 'ჰოპლიტი', 'ფალანგელი', 'პიკინერი', 'ტანკსაწინააღმდეგო მსროლელი', 'იონური შუბოსანი'],
  har: [null, 'ცხენოსანი მშვილდოსანი', 'ცხენოსანი არბალეტოსანი', 'კარაბინერი', 'ჯავშანმანქანა', 'ჰოვერ-მსროლელი'],
  aa: [null, null, null, null, 'საზენიტო ქვემეხი', 'საზენიტო ლაზერი'],
  hel: [null, null, null, null, 'საბრძოლო შვეულმფრენი', 'ანტიგრავიტაციული მოიერიშე'],
  sub: [null, null, null, null, 'წყალქვეშა ნავი', 'სტელს-წყალქვეშა ნავი'],
  bsh: [null, null, null, 'ხაზოვანი ხომალდი', 'ლინკორი', 'პლაზმური ლინკორი'],
  sft: [null, null, null, null, null, 'კოსმოსური გამანადგურებელი'],
  scr: [null, null, null, null, null, 'კოსმოსური კრეისერი'],
  rng: ['შურდულოსანი', 'მშვილდოსანი', 'არბალეტოსანი', 'მუშკეტერი', 'ავტომატჩიკი', 'ლაზერმსროლელი'],
  cav: [null, 'საბრძოლო ეტლი', 'რაინდი', 'დრაგუნი', 'ტანკი', 'მექა-მებრძოლი'],
  sie: [null, null, 'კატაპულტა', 'ზარბაზანი', 'რაკეტსატყორცნი', 'პლაზმური ქვემეხი'],
  prs: ['შამანი', 'ქურუმი', 'ბერი', 'მღვდელი', 'სამხედრო ექიმი', 'ნანო-მკურნალი'],
  prp: [null, null, 'წინასწარმეტყველი', 'წინასწარმეტყველი', 'ამინდის ოსტატი', 'ორბიტალური ოპერატორი'],
  spy: [null, null, 'ჯაშუში', 'ჯაშუში', 'აგენტი', 'აგენტი'],
  hro: [null, 'მხედართმთავარი', 'რაინდი-მეთაური', 'გენერალი', 'მარშალი', 'მეთაური-ანდროიდი'],
  air: [null, null, null, null, 'მოიერიშე თვითმფრინავი', 'რეაქტიული გამანადგურებელი'],
  bmb: [null, null, null, null, 'ბომბდამშენი', 'პლაზმური ბომბდამშენი'],
  trn: [null, 'სატვირთო ნავი', 'სადესანტო გემი', 'სადესანტო გემი', 'სადესანტო ხომალდი', 'სადესანტო კატერი'],
  fsh: ['თევზსაჭერი ნავი', 'თევზსაჭერი ნავი', 'თევზსაჭერი ნავი', 'სათევზაო გემი', 'სათევზაო კატერი', 'სათევზაო კატერი'],
  nav: [null, 'ნიჩბიანი ხომალდი', 'იალქნიანი ხომალდი', 'ზარბაზნიანი ფრეგატი', 'გამანადგურებელი', 'პლაზმური კრეისერი'],
};
// damage multipliers: attacker role -> target class
const BONUS = {
  wrk: { bld: 0.4 },
  inf: { cav: 1.4, har: 1.3, bld: 1.0, sie: 1.4, aa: 1.3, pik: 1.3 },
  pik: { cav: 3.2, har: 2.6, sie: 1.3, bld: 0.7, aa: 1.4 },
  rng: { inf: 1.3, pik: 1.3, cav: 0.7, bld: 0.35, wrk: 1.2 },
  cav: { rng: 1.7, har: 1.3, aa: 1.6, sie: 2.0, wrk: 1.3, bld: 0.6 },
  har: { inf: 1.2, pik: 1.4, rng: 1.2, sie: 1.3, wrk: 1.3, bld: 0.35, cav: 0.8 },
  sie: { bld: 3.5, inf: 1.0, cav: 0.8, sie: 1.5, aa: 1.4 },
  aa: { air: 3.2, bmb: 3.2, hel: 3.0, sft: 2.6, scr: 2.2, bld: 0.2, inf: 0.5, pik: 0.5, rng: 0.5, cav: 0.4, har: 0.5 },
  hel: { cav: 1.8, har: 1.6, sie: 1.6, aa: 0.6, inf: 1.1, bld: 0.5 },
  sub: { nav: 2.4, bsh: 2.4, trn: 2.6, fsh: 2.6, sub: 1.2 },
  bsh: { bld: 2.4, nav: 1.1, inf: 0.9, sub: 0.3 },
  sft: { air: 1.7, bmb: 1.8, hel: 1.8, scr: 1.3, bld: 0.5 },
  scr: { bld: 2.2, cav: 1.4, sie: 1.4, nav: 1.4, bsh: 1.4, aa: 1.2 },
  tower: { bld: 1.0 },
  nav: { fsh: 1.6, nav: 1.2, sub: 1.8, bld: 0.8 },
  air: { air: 1.5, bmb: 1.8, hel: 1.8, sft: 0.8, cav: 0.8, bld: 0.3 },
  bmb: { bld: 2.6, sie: 1.5, cav: 1.2 },
};
// projectile kinds by role & epoch
const PROJ = {
  rng: ['stone', 'arrow', 'bolt', 'ball', 'bullet', 'laser'],
  sie: [null, null, 'rock', 'cannon', 'rocket', 'plasma'],
  nav: [null, 'arrow', 'bolt', 'cannon', 'bullet', 'laser'],
  air: [null, null, null, null, 'bullet', 'laser'],
  bmb: [null, null, null, null, 'bomb', 'plasma'],
  tower: ['arrow', 'arrow', 'arrow', 'ball', 'bullet', 'laser'],
  pik: [null, null, null, null, 'rocket', 'laser'],
  har: [null, 'arrow', 'bolt', 'ball', 'bullet', 'laser'],
  aa: [null, null, null, null, 'bullet', 'laser'],
  hel: [null, null, null, null, 'rocket', 'laser'],
  sub: [null, null, null, null, 'rocket', 'plasma'],
  bsh: [null, null, null, 'cannon', 'cannon', 'plasma'],
  sft: [null, null, null, null, null, 'laser'],
  scr: [null, null, null, null, null, 'plasma'],
};

const UT = {};       // unit type key -> def, e.g. 'inf2'
const TYPES = [];    // index -> key (for network encoding)
for (const r in ROLES) {
  for (let e = 0; e < 6; e++) {
    if (!UNAMES[r][e]) continue;
    const b = ROLES[r], m = 1 + 0.38 * e, cm = 1 + 0.22 * e;
    const cost = {};
    for (const k in b.cost) cost[k] = Math.round(b.cost[k] * cm / 5) * 5;
    if (r !== 'wrk' && r !== 'fsh' && e >= 3) cost.gold = (cost.gold || 0) + 10 * e;
    const ir = { inf: 20, pik: 15, rng: 15, cav: 35, har: 25, sie: 60, nav: 40, bsh: 60 }[r];
    if (ir && e >= 2) cost.iron = Math.round(ir * (1 + 0.25 * (e - 2)) / 5) * 5; // iron from the medieval age on
    UT[r + e] = {
      key: r + e, role: r, e, n: UNAMES[r][e],
      hp: Math.round(b.hp * (r === 'wrk' ? 1 + 0.1 * e : m)),
      atk: Math.round(b.atk * (r === 'wrk' ? 1 : m) * 10) / 10,
      arm: b.arm + (r === 'wrk' ? 0 : Math.floor(e / 2)),
      rng: r === 'pik' && e >= 4 ? 4.5 : b.rng + (r === 'rng' || r === 'sie' || r === 'har' ? e * 0.25 : 0),
      spd: b.spd * (r === 'cav' && e >= 4 ? 1.05 : 1) * (r === 'wrk' ? 1 + 0.03 * e : 1),
      cd: b.cd, sight: b.sight, cost: r === 'wrk' ? { food: 50 } : r === 'fsh' ? { wood: 60 } : r === 'trn' ? { wood: 150 } : cost, naval: !!b.naval, cargo: b.cargo || 0, air: !!b.air, groundOnly: !!b.groundOnly, heal: b.heal ? b.heal * (1 + 0.2 * e) : 0, hero: !!b.hero, power: !!b.power, aa: !!b.aa, shipOnly: !!b.shipOnly,
      time: b.time, pop: b.pop, splash: b.splash || 0,
      proj: PROJ[r] ? PROJ[r][e] : null,
      big: r === 'cav' || r === 'sie' || r === 'har' || r === 'aa' || !!b.naval || !!b.air,
    };
    TYPES.push(r + e);
  }
}

const BT = {
  tc: { n: 'ქალაქის ცენტრი', s: 3, hp: 3500, cost: null, time: 60, pop: 10, drop: 1, atk: 6, rng: 6.5, cd: 2, sight: 9, train: ['wrk', 'hro'] },
  house: { n: 'სახლი', s: 2, hp: 550, cost: { wood: 50 }, time: 14, pop: 8, sight: 4 },
  store: { n: 'საწყობი', s: 2, hp: 700, cost: { wood: 100 }, time: 18, drop: 1, sight: 5 },
  farm: { n: 'ფერმა', s: 2, hp: 650, cost: { wood: 80 }, time: 14, farm: 1, sight: 4 },
  bar: { n: 'ყაზარმა', s: 3, hp: 1600, cost: { wood: 150 }, time: 28, sight: 6, train: ['inf', 'pik', 'rng'] },
  fac: { n: 'საომარი სახელოსნო', s: 3, hp: 1600, cost: { wood: 150, gold: 100 }, time: 32, sight: 6, train: ['cav', 'har', 'sie', 'aa'], ep: 1 },
  market: { n: 'ბაზარი', s: 2, hp: 950, cost: { wood: 175 }, time: 22, sight: 5, ep: 1 },
  wonder: { n: 'საოცრება', s: 3, hp: 6400, cost: { food: 20000, wood: 20000, stone: 20000, gold: 20000 }, time: 600, sight: 8, ep: 2 },
  spyh: { n: 'ჯაშუშების სახლი', s: 2, hp: 900, cost: { wood: 150, gold: 150 }, time: 30, sight: 6, train: ['spy'], ep: 2, after: 'fort' },
  fort: { n: 'ციხესიმაგრე', s: 3, hp: 5100, cost: { wood: 150, stone: 400, iron: 100 }, time: 60, sight: 10, atk: 14, rng: 7, cd: 1.6, train: ['inf', 'pik', 'rng', 'cav', 'har'], ep: 2 },
  airport: { n: 'აეროდრომი', s: 3, hp: 2250, cost: { wood: 200, stone: 150, iron: 150 }, time: 40, sight: 8, train: ['air', 'hel', 'bmb'], ep: 4 },
  spaceport: { n: 'კოსმოდრომი', s: 3, hp: 2900, cost: { wood: 200, stone: 300, gold: 300, iron: 300 }, time: 50, sight: 9, train: ['sft', 'scr'], ep: 5 },
  univ: { n: 'უნივერსიტეტი', s: 2, hp: 1450, cost: { wood: 150, stone: 100, gold: 60 }, time: 30, sight: 6, ep: 1 },
  hosp: { n: 'ჰოსპიტალი', s: 2, hp: 1300, cost: { wood: 140, stone: 80, gold: 60 }, time: 28, sight: 6, pop: 10, ep: 2 },
  temple: { n: 'ტაძარი', s: 2, hp: 1300, cost: { wood: 120, stone: 100, gold: 40 }, time: 30, sight: 7, train: ['prs', 'prp'], ep: 1 },
  dock: { n: 'ნავსადგური', s: 2, hp: 1100, cost: { wood: 150 }, time: 24, sight: 7, train: ['fsh', 'nav', 'sub', 'bsh', 'trn'], dock: 1 },
  bridge: { n: 'ხიდი', s: 1, hp: 1450, cost: { wood: 100, stone: 60 }, time: 30, sight: 3, bridge: 1 },
  bridgeV: { n: 'ხიდი', s: 1, hp: 1450, cost: { wood: 100, stone: 60 }, time: 30, sight: 3, bridge: 1 },
  wall: { n: 'კედელი', s: 1, hp: 1300, cost: { stone: 10 }, time: 5, sight: 2, wall: 1 },
  gate: { n: 'ჭიშკარი', s: 1, hp: 1600, cost: { wood: 20, stone: 30 }, time: 10, sight: 3, gate: 1 },
  tower: { n: 'საგუშაგო კოშკი', s: 1, hp: 1800, cost: { wood: 50, stone: 120 }, time: 22, atk: 8, rng: 7, cd: 1.5, sight: 9, ep: 1 },
};
const BTYPES = Object.keys(BT);
for (const k of BTYPES) TYPES.push(k);
const TIDX = {}; TYPES.forEach((k, i) => TIDX[k] = i);

const RT = {
  tree: { r: 'wood', amt: 300 },
  berry: { r: 'food', amt: 400 },
  gold: { r: 'gold', amt: 10000, cap: 6 },   // at most 6 workers around a mine
  stone: { r: 'stone', amt: 10000, cap: 6 },
  iron: { r: 'iron', amt: 10000, cap: 6 },
  fish: { r: 'food', amt: 900, water: 1 },  // gathered by fishing boats
  meat: { r: 'food', amt: 250 },            // a hunted deer
};
// wild animals: deer to hunt, wolves that go for a worker left alone
const SPY_BURN_T = 5, FIRE_T = 30, FIRE_DPS = 25; // a spy needs 5 s at a storehouse; the fire burns 30 s at 25 hp/s unless workers put it out
const ANIMALS = { deer: { n: 'ირემი', food: 250, hp: 30, spd: 0.7, run: 2.4 }, wolf: { n: 'მგელი', food: 120, hp: 90, spd: 0.8, run: 2.1, bite: 6 } };
const GATHER = { food: 0.95, wood: 0.8, gold: 0.7, stone: 0.7, iron: 0.65, farm: 0.42 };

// ---- helpers ----
function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function costStr(c) {
  if (!c) return '';
  return RES.filter(r => c[r]).map(r => c[r] + ' ' + RESN[r]).join(', ');
}
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function dist(ax, ay, bx, by) { const dx = ax - bx, dy = ay - by; return Math.sqrt(dx * dx + dy * dy); }
// base64-ish fixed-width encoding for the network
const B64 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_';
const B64I = {}; for (let i = 0; i < 64; i++) B64I[B64[i]] = i;
function enc(v, w) { v = Math.max(0, Math.round(v)); let s = ''; for (let i = 0; i < w; i++) { s = B64[v & 63] + s; v >>= 6; } return s; }
function dec(s, o, w) { let v = 0; for (let i = 0; i < w; i++) v = v * 64 + (B64I[s[o + i]] || 0); return v; }
function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
