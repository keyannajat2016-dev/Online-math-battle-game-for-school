const rnd = (n) => Math.floor(Math.random() * n);
const pick = (arr) => arr[rnd(arr.length)];
const gcd = (a, b) => (b === 0 ? a : gcd(b, a % b));

function fracStr(n, d) {
  const g = gcd(n, d);
  return `${n / g}/${d / g}`;
}

const generators = {
  1: () => {
    const a = 1 + rnd(10);
    const b = 1 + rnd(10);
    if (Math.random() < 0.5) return { q: `${a} + ${b}`, a: a + b };
    const [hi, lo] = a >= b ? [a, b] : [b, a];
    return { q: `${hi} − ${lo}`, a: hi - lo };
  },
  2: () => {
    const roll = Math.random();
    if (roll < 0.4) {
      const a = 10 + rnd(80);
      const b = 1 + rnd(30);
      return { q: `${a} + ${b}`, a: a + b };
    }
    if (roll < 0.7) {
      const a = 30 + rnd(60);
      const b = 1 + rnd(20);
      return { q: `${a} − ${b}`, a: a - b };
    }
    const a = 2 + rnd(8);
    const b = 2 + rnd(8);
    return { q: `${a} × ${b}`, a: a * b };
  },
  3: () => {
    const roll = Math.random();
    if (roll < 0.4) {
      const a = 2 + rnd(10);
      const b = 2 + rnd(10);
      return { q: `${a} × ${b}`, a: a * b };
    }
    if (roll < 0.7) {
      const b = 2 + rnd(9);
      const r = 1 + rnd(9);
      return { q: `${b * r} ÷ ${b}`, a: r };
    }
    const a = 100 + rnd(800);
    const b = 10 + rnd(200);
    return Math.random() < 0.5 ? { q: `${a} + ${b}`, a: a + b } : { q: `${a} − ${b}`, a: a - b };
  },
  4: () => {
    const roll = Math.random();
    if (roll < 0.35) {
      const a = 11 + rnd(20);
      const b = 3 + rnd(9);
      return { q: `${a} × ${b}`, a: a * b };
    }
    if (roll < 0.6) {
      const b = 3 + rnd(12);
      const r = 3 + rnd(12);
      return { q: `${b * r} ÷ ${b}`, a: r };
    }
    if (roll < 0.8) {
      const n = rnd(9) + 1;
      const d = n + 1 + rnd(8);
      const n2 = rnd(9) + 1;
      const d2 = d;
      return { q: `${n}/${d} + ${n2}/${d2} (answer as a fraction like 3/4)`, a: fracStr(n + n2, d), exact: true };
    }
    const a = 2 + rnd(12);
    const b = 2 + rnd(12);
    const c = 2 + rnd(9);
    return { q: `${a} × ${b} + ${c}`, a: a * b + c };
  },
  5: () => {
    const roll = Math.random();
    if (roll < 0.35) {
      const n = 1 + rnd(8);
      const d = n + 1 + rnd(10);
      const n2 = 1 + rnd(8);
      const d2 = d;
      const s = n + n2;
      return { q: `${n}/${d} + ${n2}/${d2} (answer as a fraction like 3/4)`, a: fracStr(s, d), exact: true };
    }
    if (roll < 0.6) {
      const a = (rnd(900) + 100) / 10;
      const b = (rnd(500) + 50) / 10;
      return { q: `${a.toFixed(1)} + ${b.toFixed(1)}`, a: +(a + b).toFixed(1) };
    }
    if (roll < 0.8) {
      const pct = pick([10, 20, 25, 50, 75]);
      const base = pick([40, 60, 80, 100, 120, 200]);
      return { q: `${pct}% of ${base}`, a: (pct / 100) * base };
    }
    const a = 12 + rnd(30);
    const b = 3 + rnd(8);
    return { q: `${a} × ${b}`, a: a * b };
  },
  6: () => {
    const roll = Math.random();
    if (roll < 0.3) {
      const a = 2 + rnd(15);
      const b = 2 + rnd(15);
      return { q: `${a}²`, a: a * a };
    }
    if (roll < 0.55) {
      const a = rnd(20) - 10;
      const b = rnd(20) - 10;
      return { q: `${a} + (${b})`, a: a + b };
    }
    if (roll < 0.8) {
      const x = 1 + rnd(12);
      const c = 1 + rnd(20);
      return { q: `Solve for x:  ${x}x = ${x * c}`, a: c };
    }
    const ratio = pick([[2, 3], [3, 4], [2, 5], [4, 5]]);
    const mult = 2 + rnd(6);
    const total = (ratio[0] + ratio[1]) * mult;
    return { q: `A class has ${total} students split ${ratio[0]}:${ratio[1]}. How many are in the larger group?`, a: Math.max(ratio[0], ratio[1]) * mult };
  },
  7: () => {
    const roll = Math.random();
    if (roll < 0.3) {
      const a = rnd(30) - 15;
      const b = rnd(15) - 20;
      return { q: `${a} − (${b})`, a: a - b };
    }
    if (roll < 0.55) {
      const x = 2 + rnd(15);
      const a = 2 + rnd(8);
      const b = rnd(20) - 10;
      return { q: `Solve for x:  ${a}x + ${b} = ${a * x + b}`, a: x };
    }
    if (roll < 0.8) {
      const pct = pick([5, 12, 15, 30, 45, 60, 85]);
      const base = pick([60, 80, 140, 160, 240, 300]);
      return { q: `${pct}% of ${base}`, a: (pct / 100) * base };
    }
    const a = 6 + rnd(10);
    const b = 3 + rnd(12);
    return { q: `Area of a triangle with base ${2 * a} and height ${b}`, a: a * b };
  }
};

function makeQuestion(grade) {
  const g = Math.min(7, Math.max(1, grade | 0 || 1));
  const { q, a, exact } = generators[g]();
  const answer = exact ? a : a;
  const numeric = typeof answer === 'number';
  let choices;
  if (numeric) {
    const set = new Set([answer]);
    const spread = Math.max(2, Math.round(Math.abs(answer) * 0.25));
    while (set.size < 4) {
      const off = pick([-3, -2, -1, 1, 2, 3]) * Math.max(1, rnd(spread));
      const c = +(answer + off).toFixed(2);
      if (c !== answer && c >= -50) set.add(c);
    }
    choices = [...set].sort(() => Math.random() - 0.5);
  }
  return { q, answer, choices, exact: !!exact };
}

function checkAnswer(question, input) {
  if (question.exact) {
    return String(input).trim().replace(/\s+/g, '') === String(question.answer).replace(/\s+/g, '');
  }
  const n = Number(input);
  return Number.isFinite(n) && Math.abs(n - question.answer) < 1e-9;
}

module.exports = { makeQuestion, checkAnswer, GRADE_MAX: 7 };
