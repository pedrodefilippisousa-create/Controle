// Cálculos financeiros. Funções puras sobre o documento do store.
//
// Regime de caixa: um gasto conta no mês em que o dinheiro sai.
// Compra no cartão conta no mês de vencimento da fatura em que cai a parcela.

import { today, thisMonth, monthOf, addMonthsKey, monthDiff, dateInMonth } from './format.js';

export function toBase(db, amount, cur) {
  const { base, rates } = db.settings;
  if (!cur || cur === base) return amount;
  return amount * (rates[cur] || 1);
}

export const byId = list => Object.fromEntries(list.map(x => [x.id, x]));

// ---------- Recorrentes ----------

export function occursIn(r, key) {
  if (r.active === false || !r.start || key < r.start) return false;
  if (r.end && key > r.end) return false;
  if ((r.skip || []).includes(key)) return false;
  return monthDiff(r.start, key) % (r.freq || 1) === 0;
}

export function nextOccurrence(r, from = today()) {
  let key = monthOf(from) < r.start ? r.start : monthOf(from);
  for (let i = 0; i < 24; i++, key = addMonthsKey(key, 1)) {
    const d = dateInMonth(key, r.day || 1);
    if (occursIn(r, key) && d >= from) return d;
  }
  return null;
}

// ---------- Cartões ----------

// Mês de fechamento da fatura em que cai uma compra feita em `date`.
export function closeKeyFor(card, date) {
  const key = monthOf(date);
  return +date.slice(8, 10) > (card.closeDay || 31) ? addMonthsKey(key, 1) : key;
}

export function dueDateFor(card, closeKey) {
  const dueKey = (card.dueDay || 10) <= (card.closeDay || 1) ? addMonthsKey(closeKey, 1) : closeKey;
  return dateInMonth(dueKey, card.dueDay || 10);
}

export function closeDateFor(card, closeKey) {
  return dateInMonth(closeKey, card.closeDay || 31);
}

// Todas as parcelas lançadas num cartão (compras + recorrentes no cartão).
export function cardItems(db, card, horizon = addMonthsKey(thisMonth(), 18)) {
  const items = [];
  for (const t of db.tx) {
    if (t.cardId !== card.id || t.type !== 'out') continue;
    const n = Math.max(1, t.n || 1);
    const first = t.closeKey || closeKeyFor(card, t.date); // importadas já sabem a fatura
    // Parcelas importadas no meio (ex.: 2 de 5) começam na que veio na fatura:
    // as anteriores foram pagas antes de usar o app e não mexem no saldo.
    for (let i = (t.fromIdx || 1) - 1; i < n; i++) {
      const closeKey = addMonthsKey(first, i);
      items.push({ key: t.id + ':' + i, txId: t.id, closeKey, due: dueDateFor(card, closeKey), amount: t.amount / n, cur: t.cur, catId: t.catId, desc: t.desc, idx: i + 1, n, date: t.date });
    }
  }
  for (const r of db.recurring) {
    if (r.cardId !== card.id || r.kind !== 'out') continue;
    for (let key = r.start; key <= horizon; key = addMonthsKey(key, 1)) {
      if (!occursIn(r, key)) continue;
      const date = dateInMonth(key, r.day || 1);
      const closeKey = closeKeyFor(card, date);
      items.push({ key: r.id + ':' + key, recId: r.id, closeKey, due: dueDateFor(card, closeKey), amount: r.amount, cur: r.cur, catId: r.catId, desc: r.desc, date, rec: true });
    }
  }
  return items;
}

export function invoices(db, card) {
  const groups = new Map();
  for (const it of cardItems(db, card)) {
    if (!groups.has(it.closeKey)) groups.set(it.closeKey, { closeKey: it.closeKey, due: it.due, close: closeDateFor(card, it.closeKey), items: [], total: 0 });
    const g = groups.get(it.closeKey);
    g.items.push(it);
    g.total += toBase(db, it.amount, it.cur);
  }
  const t = today();
  return [...groups.values()]
    .map(g => ({ ...g, status: g.due <= t ? 'paga' : g.close < t ? 'fechada' : 'aberta', items: g.items.sort((a, b) => b.date.localeCompare(a.date)) }))
    .sort((a, b) => a.closeKey.localeCompare(b.closeKey));
}

// Limite comprometido: tudo que ainda não venceu. A fatura que vence hoje já
// saiu da conta (accountBalance), então não conta de novo como dívida.
export function cardUsed(db, card) {
  const t = today();
  return cardItems(db, card).filter(i => i.due > t).reduce((s, i) => s + toBase(db, i.amount, i.cur), 0);
}

// ---------- Mês ----------

// Linhas que afetam o caixa no mês `key`.
// bucket: renda | fixos | cartao | variaveis
export function monthEvents(db, key) {
  const ev = [];
  for (const t of db.tx) {
    if (t.cardId || t.type === 'transfer' || monthOf(t.date) !== key) continue;
    ev.push({ id: t.id, src: 'tx', kind: t.type, bucket: t.type === 'in' ? 'renda' : 'variaveis', date: t.date, desc: t.desc, amount: t.amount, cur: t.cur, base: toBase(db, t.amount, t.cur), catId: t.catId, accountId: t.accountId, ref: t });
  }
  for (const r of db.recurring) {
    if (r.cardId || !occursIn(r, key)) continue;
    ev.push({ id: r.id + ':' + key, src: 'rec', kind: r.kind, bucket: r.kind === 'in' ? 'renda' : 'fixos', date: dateInMonth(key, r.day || 1), desc: r.desc, amount: r.amount, cur: r.cur, base: toBase(db, r.amount, r.cur), catId: r.catId, accountId: r.accountId, ref: r, sub: r.sub });
  }
  for (const card of db.cards) {
    for (const inv of invoices(db, card)) {
      if (monthOf(inv.due) !== key) continue;
      ev.push({ id: card.id + ':' + inv.closeKey, src: 'invoice', kind: 'out', bucket: 'cartao', date: inv.due, desc: 'Fatura ' + card.name, amount: inv.total, cur: db.settings.base, base: inv.total, card, inv, ref: card });
    }
  }
  return ev.sort((a, b) => b.date.localeCompare(a.date));
}

export function investedIn(db, key) {
  return db.ops.filter(o => monthOf(o.date) === key).reduce((s, o) => {
    const a = db.assets.find(x => x.id === o.assetId);
    const v = toBase(db, o.qty * o.price, a?.cur);
    return s + (o.side === 'sell' ? -v : v);
  }, 0);
}

export function monthSummary(db, key) {
  const s = { renda: 0, fixos: 0, cartao: 0, variaveis: 0 };
  for (const e of monthEvents(db, key)) s[e.bucket] += e.base;
  const investido = Math.max(0, investedIn(db, key));
  const gastos = s.fixos + s.cartao + s.variaveis;
  return { ...s, gastos, investido, sobra: s.renda - gastos - investido };
}

// Gasto por categoria no mês, abrindo as faturas nas parcelas.
export function spendByCategory(db, key) {
  const totals = {};
  const add = (catId, v) => (totals[catId || '_'] = (totals[catId || '_'] || 0) + v);
  for (const e of monthEvents(db, key)) {
    if (e.kind !== 'out') continue;
    if (e.src === 'invoice') e.inv.items.forEach(i => add(i.catId, toBase(db, i.amount, i.cur)));
    else add(e.catId, e.base);
  }
  return Object.entries(totals).map(([catId, value]) => ({ catId, value })).sort((a, b) => b.value - a.value);
}

export function history(db, key, n = 6) {
  return Array.from({ length: n }, (_, i) => {
    const k = addMonthsKey(key, i - n + 1);
    return { key: k, ...monthSummary(db, k) };
  });
}

// Próximas saídas: fixos e faturas dentro de `days` dias.
export function upcoming(db, days = 30) {
  const from = today();
  const lim = new Date(); lim.setDate(lim.getDate() + days);
  const to = lim.toISOString().slice(0, 10);
  const out = [];
  for (const r of db.recurring) {
    if (r.kind !== 'out' || r.cardId) continue;
    const d = nextOccurrence(r, from);
    if (d && d <= to) out.push({ id: r.id, date: d, desc: r.desc, amount: toBase(db, r.amount, r.cur), kind: r.sub ? 'Assinatura' : 'Fixo' });
  }
  for (const card of db.cards) {
    for (const inv of invoices(db, card)) {
      if (inv.due >= from && inv.due <= to) out.push({ id: card.id + inv.closeKey, date: inv.due, desc: 'Fatura ' + card.name, amount: inv.total, kind: 'Cartão' });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

// ---------- Contas ----------

export function accountBalance(db, acc, upTo = today()) {
  let bal = +acc.initial || 0;
  const conv = (v, cur) => (cur === acc.cur ? v : toBase(db, v, cur) / (acc.cur === db.settings.base ? 1 : db.settings.rates[acc.cur] || 1));
  for (const t of db.tx) {
    if (t.date > upTo || t.cardId) continue;
    if (t.type === 'transfer') {
      if (t.accountId === acc.id) bal -= conv(t.amount, t.cur);
      if (t.toAccountId === acc.id) bal += conv(t.amount, t.cur);
    } else if (t.accountId === acc.id) bal += (t.type === 'in' ? 1 : -1) * conv(t.amount, t.cur);
  }
  const nowKey = monthOf(upTo);
  for (const r of db.recurring) {
    if (r.cardId || r.accountId !== acc.id || !r.start) continue;
    for (let k = r.start; k <= nowKey; k = addMonthsKey(k, 1)) {
      if (occursIn(r, k) && dateInMonth(k, r.day || 1) <= upTo) bal += (r.kind === 'in' ? 1 : -1) * conv(r.amount, r.cur);
    }
  }
  for (const card of db.cards) {
    if (card.payAccountId !== acc.id) continue;
    for (const inv of invoices(db, card)) if (inv.due <= upTo) bal -= conv(inv.total, db.settings.base);
  }
  for (const o of db.ops) {
    if (o.accountId !== acc.id || o.date > upTo) continue;
    const a = db.assets.find(x => x.id === o.assetId);
    bal += (o.side === 'sell' ? 1 : -1) * conv(o.qty * o.price, a?.cur);
  }
  return bal;
}

// ---------- Investimentos ----------

export function position(db, asset) {
  let qty = 0, cost = 0, realized = 0;
  const ops = db.ops.filter(o => o.assetId === asset.id).sort((a, b) => a.date.localeCompare(b.date));
  for (const o of ops) {
    if (o.side === 'sell') {
      const avg = qty ? cost / qty : 0;
      const q = Math.min(o.qty, qty);
      realized += q * (o.price - avg);
      cost -= q * avg; qty -= q;
    } else { qty += o.qty; cost += o.qty * o.price; }
  }
  const divs = db.dividends.filter(d => d.assetId === asset.id).reduce((s, d) => s + d.amount, 0);
  const market = qty * (asset.price || 0);
  return { qty, avg: qty ? cost / qty : 0, cost, market, pl: market - cost, plPct: cost ? (market - cost) / cost : 0, divs, realized, first: ops[0]?.date };
}

export function portfolio(db) {
  const rows = db.assets.map(a => ({ asset: a, ...position(db, a) }));
  const tot = rows.reduce((t, r) => {
    t.cost += toBase(db, r.cost, r.asset.cur);
    t.market += toBase(db, r.market, r.asset.cur);
    t.divs += toBase(db, r.divs, r.asset.cur);
    return t;
  }, { cost: 0, market: 0, divs: 0 });
  const byClass = {};
  rows.forEach(r => (byClass[r.asset.klass] = (byClass[r.asset.klass] || 0) + toBase(db, r.market, r.asset.cur)));
  return { rows, ...tot, pl: tot.market - tot.cost, plPct: tot.cost ? (tot.market - tot.cost) / tot.cost : 0, byClass };
}

// ---------- Patrimônio ----------

export function netWorth(db) {
  const cash = db.accounts.reduce((s, a) => s + toBase(db, accountBalance(db, a), a.cur), 0);
  const inv = portfolio(db).market;
  const debt = db.cards.reduce((s, c) => s + cardUsed(db, c), 0);
  return { cash, inv, debt, total: cash + inv - debt };
}

// ---------- Orçamentos e metas ----------

export function budgetUsage(db, key) {
  const spent = Object.fromEntries(spendByCategory(db, key).map(x => [x.catId, x.value]));
  return db.budgets.map(b => ({ ...b, spent: spent[b.catId] || 0, ratio: b.limit ? (spent[b.catId] || 0) / b.limit : 0 }));
}

export function goalPlan(goal) {
  const left = Math.max(0, goal.target - (goal.saved || 0));
  if (!goal.deadline) return { left, monthly: null, months: null };
  const months = Math.max(1, monthDiff(thisMonth(), goal.deadline.slice(0, 7)));
  return { left, months, monthly: left / months };
}
