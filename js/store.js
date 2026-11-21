// Estado do app: um documento JSON salvo no aparelho e, se configurado,
// sincronizado com o Supabase. Cada item tem `u` (timestamp da última edição)
// e exclusões viram lápides em `deleted`, para que o merge entre aparelhos
// nunca ressuscite nem perca itens.

import { uid, today, thisMonth, addMonthsKey } from './format.js';

const KEY = 'controle_v2';
export const COLS = ['categories', 'accounts', 'cards', 'tx', 'recurring', 'budgets', 'goals', 'assets', 'ops', 'dividends'];

export const PALETTE = ['#1F6B4A', '#2F6F9F', '#D99A1E', '#7A4E8C', '#B9412B', '#3E8E8A', '#8C6A3F', '#5B6EC2', '#A8487A', '#6E8B3D', '#C26A1F', '#4A5A66'];

const DEFAULT_CATEGORIES = [
  ['Alimentação', 'out'], ['Mercado', 'out'], ['Transporte', 'out'], ['Moradia', 'out'],
  ['Saúde', 'out'], ['Educação', 'out'], ['Lazer', 'out'], ['Assinaturas', 'out'],
  ['Compras', 'out'], ['Contas da casa', 'out'], ['Outros gastos', 'out'],
  ['Salário', 'in'], ['Mesada', 'in'], ['Renda extra', 'in'], ['Outras entradas', 'in'],
];

export function blankDB() {
  const now = Date.now();
  return {
    v: 2,
    settings: { base: 'BRL', currencies: ['BRL', 'USD'], rates: { USD: 5.4, EUR: 5.9 }, theme: 'dark', name: '', u: 0 },
    categories: DEFAULT_CATEGORIES.map(([name, kind], i) => ({ id: 'c' + i, name, kind, color: PALETTE[i % PALETTE.length], u: 0 })),
    accounts: [{ id: 'acc_main', name: 'Conta corrente', type: 'corrente', cur: 'BRL', initial: 0, u: 0 }],
    cards: [], tx: [], recurring: [], budgets: [], goals: [], assets: [], ops: [], dividends: [],
    deleted: {},
    meta: { created: now },
  };
}

function normalize(db) {
  const base = blankDB();
  const out = { ...base, ...db, settings: { ...base.settings, ...(db.settings || {}) } };
  for (const c of COLS) if (!Array.isArray(out[c])) out[c] = [];
  out.deleted = out.deleted || {};
  return out;
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return normalize(JSON.parse(raw));
  } catch (e) { console.warn('Falha ao ler dados locais', e); }
  return null;
}

let DB = load() || blankDB();
let dirty = localStorage.getItem(KEY + ':dirty') === '1';
let version = 0; // sobe a cada edição local; o sync usa para não perder edições feitas durante o envio
const listeners = new Set();

export const getDB = () => DB;
export const isDirty = () => dirty;
export const getVersion = () => version;

export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }

function persist({ markDirty = true } = {}) {
  if (markDirty) { dirty = true; version++; }
  try {
    localStorage.setItem(KEY, JSON.stringify(DB));
    localStorage.setItem(KEY + ':dirty', dirty ? '1' : '0');
  } catch (e) { console.warn('Falha ao salvar', e); }
  listeners.forEach(fn => fn(DB));
}

export function markClean() {
  dirty = false;
  try { localStorage.setItem(KEY + ':dirty', '0'); } catch {}
}

// ---------- Mutações ----------

export function upsert(col, item) {
  const it = { ...item, id: item.id || uid(), u: Date.now() };
  const list = DB[col];
  const i = list.findIndex(x => x.id === it.id);
  DB = { ...DB, [col]: i >= 0 ? list.map(x => (x.id === it.id ? it : x)) : [...list, it] };
  persist();
  return it;
}

export function upsertMany(col, items) {
  const now = Date.now();
  const byId = new Map(DB[col].map(x => [x.id, x]));
  const saved = items.map(item => ({ ...item, id: item.id || uid(), u: now }));
  saved.forEach(it => byId.set(it.id, it));
  DB = { ...DB, [col]: [...byId.values()] };
  persist();
  return saved;
}

export function remove(col, id) {
  DB = { ...DB, [col]: DB[col].filter(x => x.id !== id), deleted: { ...DB.deleted, [id]: Date.now() } };
  persist();
}

export function removeWhere(col, pred) {
  const gone = DB[col].filter(pred);
  if (!gone.length) return;
  const deleted = { ...DB.deleted };
  gone.forEach(x => (deleted[x.id] = Date.now()));
  DB = { ...DB, [col]: DB[col].filter(x => !pred(x)), deleted };
  persist();
}

export function setSettings(patch) {
  DB = { ...DB, settings: { ...DB.settings, ...patch, u: Date.now() } };
  persist();
}

export function replaceAll(next, { markDirty = true } = {}) {
  DB = normalize(next);
  persist({ markDirty });
}

// ---------- Merge entre aparelhos ----------

export function merge(a, b) {
  a = normalize(a); b = normalize(b);
  const deleted = { ...a.deleted };
  for (const [id, t] of Object.entries(b.deleted)) deleted[id] = Math.max(deleted[id] || 0, t);
  const out = { ...a, deleted, settings: (b.settings.u || 0) > (a.settings.u || 0) ? b.settings : a.settings };
  for (const c of COLS) {
    const map = new Map();
    for (const it of [...a[c], ...b[c]]) {
      const prev = map.get(it.id);
      if (!prev || (it.u || 0) > (prev.u || 0)) map.set(it.id, it);
    }
    out[c] = [...map.values()].filter(it => !(deleted[it.id] >= (it.u || 0)));
  }
  return out;
}

// ---------- Importação ----------

// Aceita backup deste app (v2) ou do app antigo (controle-financeiro.html).
export function importBackup(data) {
  if (data && data.v === 2) return normalize(data);
  if (data && data.settings && Array.isArray(data.tx)) return fromV1(data);
  throw new Error('Arquivo não reconhecido. Use um backup .json deste app ou do app antigo.');
}

function fromV1(old) {
  const db = blankDB();
  const now = Date.now();
  db.settings = { ...db.settings, base: old.settings.baseCurrency || 'BRL', currencies: old.settings.currencies || ['BRL'], u: now };

  const catByName = new Map(db.categories.map(c => [c.name.toLowerCase(), c]));
  const catFor = (name, kind) => {
    const k = (name || (kind === 'in' ? 'Outras entradas' : 'Outros gastos')).trim();
    let c = catByName.get(k.toLowerCase());
    if (!c) {
      c = { id: uid(), name: k, kind, color: PALETTE[db.categories.length % PALETTE.length], u: now };
      db.categories.push(c); catByName.set(k.toLowerCase(), c);
    }
    return c.id;
  };

  db.tx = (old.tx || []).map(t => {
    const kind = t.type === 'entrada' ? 'in' : 'out';
    return { id: t.id || uid(), type: kind, date: t.date, desc: t.desc, amount: +t.amount || 0, cur: t.cur || 'BRL', catId: catFor(t.cat, kind), accountId: 'acc_main', u: now };
  });

  // Rendas fixas começam no mês da importação: o app antigo não tinha saldo de
  // conta, e contar meses passados inflaria o saldo sem os gastos correspondentes.
  const start = thisMonth();
  const FREQ = { mensal: 1, trimestral: 3, semestral: 6, anual: 12 };
  db.recurring = [
    ...(old.income || []).map(r => ({
      id: r.id || uid(), kind: 'in', desc: r.desc, amount: +r.amount || 0, cur: r.cur || 'BRL',
      catId: catFor(/mesada/i.test(r.desc) ? 'Mesada' : /sal[aá]rio/i.test(r.desc) ? 'Salário' : 'Outras entradas', 'in'),
      freq: 1, day: r.day || 5, start, active: r.active !== false, accountId: 'acc_main', u: now,
    })),
    ...(old.subs || []).map(s => ({
      id: s.id || uid(), kind: 'out', desc: s.name, amount: +s.amount || 0, cur: s.cur || 'BRL',
      catId: catFor('Assinaturas', 'out'), freq: FREQ[s.freq] || 1, sub: true,
      day: s.next ? +s.next.slice(8, 10) : 1, start: s.next ? s.next.slice(0, 7) : thisMonth(),
      active: s.active !== false, accountId: 'acc_main', u: now,
    })),
  ];

  // Cartões antigos não tinham fechamento: usamos fecha dia 25, vence dia 5,
  // e datamos a compra no mês anterior à 1ª parcela para manter os meses iguais.
  db.cards = (old.cards || []).map((c, i) => ({ id: c.id, name: c.name, cur: c.cur || 'BRL', limit: +c.limit || 0, closeDay: 25, dueDay: 5, payAccountId: 'acc_main', color: PALETTE[(i + 1) % PALETTE.length], u: now }));
  for (const p of old.purchases || []) {
    db.tx.push({
      id: p.id || uid(), type: 'out', date: addMonthsKey(p.start.slice(0, 7), -1) + '-01', desc: p.desc,
      amount: +p.total || 0, n: +p.n || 1, cur: p.cur || 'BRL', catId: catFor('Compras', 'out'), cardId: p.cardId, u: now,
    });
  }

  db.assets = (old.assets || []).map(a => ({ id: a.id, ticker: a.ticker, name: a.name || '', klass: a.klass || 'Ação', cur: a.cur || 'BRL', price: +a.price || +a.avg || 0, u: now }));
  db.ops = (old.assets || []).filter(a => a.qty > 0).map(a => ({ id: uid(), assetId: a.id, date: a.since || today(), side: 'buy', qty: +a.qty, price: +a.avg, u: now }));
  db.dividends = (old.dividends || []).map(d => ({ id: d.id || uid(), assetId: d.assetId, date: d.date, amount: +d.amount || 0, cur: d.cur || 'BRL', u: now }));
  return db;
}

export function exportBackup() {
  const blob = new Blob([JSON.stringify(DB, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `controle-financeiro-${today()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
