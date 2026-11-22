// Leitura de extratos e faturas (CSV e OFX) e sugestão de categoria.
// Funções puras: a tela de importação (import-form.js) só monta a prévia.

import { addMonthsKey } from './format.js';
import { closeKeyFor } from './calc.js';

// ---------- Texto do arquivo ----------

// Bancos brasileiros ainda exportam em Latin-1; tentamos UTF-8 primeiro.
export function decode(buffer) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buffer); }
  catch { return new TextDecoder('windows-1252').decode(buffer); }
}

// ---------- Valores e datas ----------

export function parseMoney(raw) {
  if (raw == null) return NaN;
  let s = String(raw).trim().replace(/ /g, ' ');
  if (!s) return NaN;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  const dc = s.match(/\s*([DC])$/i);
  if (dc) { neg = dc[1].toUpperCase() === 'D'; s = s.slice(0, dc.index); }
  s = s.replace(/R\$|US\$|BRL|USD|\s/gi, '');
  if (s.endsWith('-')) { neg = !neg; s = s.slice(0, -1); }
  if (s.startsWith('-')) { neg = !neg; s = s.slice(1); }
  if (s.startsWith('+')) s = s.slice(1);
  const lastComma = s.lastIndexOf(','), lastDot = s.lastIndexOf('.');
  if (lastComma >= 0 && lastDot >= 0) {
    s = lastComma > lastDot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (lastComma >= 0) {
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, '');
  }
  if (!/^\d*\.?\d+$/.test(s)) return NaN;
  const v = parseFloat(s);
  return neg ? -v : v;
}

export function parseDate(raw) {
  const s = String(raw || '').trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{4})(\d{2})(\d{2})/); // OFX: 20261115120000[-3:BRT]
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (m) {
    const y = m[3].length === 2 ? '20' + m[3] : m[3];
    const mo = +m[2], d = +m[1];
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  return null;
}

// "Loja X - Parcela 2/10", "PARC 02/10", coluna "2 de 10"
export function parseParcel(raw, { loose = false } = {}) {
  const s = String(raw || '');
  const m = loose ? s.match(/(\d{1,2})\s*(?:\/|de)\s*(\d{1,2})/i) : s.match(/parc\w*\.?\s*(\d{1,2})\s*(?:\/|de)\s*(\d{1,2})/i);
  if (!m) return null;
  const k = +m[1], n = +m[2];
  return k >= 1 && n > 1 && k <= n && n <= 48 ? { k, n } : null;
}

const stripParcel = desc => desc.replace(/\s*[-–]?\s*parc\w*\.?\s*\d{1,2}\s*(?:\/|de)\s*\d{1,2}/i, '').trim();

// ---------- CSV ----------

function splitCSV(text, delim) {
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.map(r => r.map(c => c.trim())).filter(r => r.some(c => c));
}

function detectDelimiter(text) {
  const sample = text.split(/\r?\n/).filter(l => l.trim()).slice(0, 15).join('\n');
  const count = d => (sample.match(new RegExp(d === '\t' ? '\t' : '\\' + d, 'g')) || []).length;
  return [';', ',', '\t', '|'].sort((a, b) => count(b) - count(a))[0];
}

const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const HEAD = {
  date: h => /^(data|date|dt)\b|release_date|data (de |do )?(lancamento|compra|transacao|movimento)/.test(h),
  desc: h => /descri|estabelecimento|title|titulo|memo|detalhe|transaction_type|^nome|lancamento$/.test(h) && !/data/.test(h),
  hist: h => /historico/.test(h),
  amount: h => /valor|amount|value|net_amount|quantia|montante/.test(h) && !/saldo|balance|dolar|usd|original/.test(h),
  parcel: h => /parcela|installment/.test(h),
};

// Acha a linha de cabeçalho (alguns extratos têm um resumo antes da tabela).
function findHeader(rows) {
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const h = rows[i].map(norm);
    const col = role => h.findIndex(HEAD[role]);
    const date = col('date'), amount = col('amount');
    if (date >= 0 && amount >= 0) {
      let desc = col('desc');
      if (desc < 0) desc = col('hist');
      return { index: i, map: { date, amount, desc, parcel: col('parcel') }, headers: rows[i] };
    }
  }
  return null;
}

// Sem cabeçalho reconhecível: adivinha pelas colunas que têm cara de data e de valor.
function guessByContent(rows) {
  const width = Math.max(...rows.map(r => r.length));
  const sample = rows.slice(0, 40);
  const score = test => Array.from({ length: width }, (_, c) => sample.filter(r => test(r[c] ?? '')).length / sample.length);
  const dateS = score(v => !!parseDate(v));
  const amtS = score(v => /\d/.test(v) && !parseDate(v) && !isNaN(parseMoney(v)));
  const textS = score(v => /[a-z]{3,}/i.test(v));
  const best = arr => arr.indexOf(Math.max(...arr));
  const date = best(dateS), amount = best(amtS.map((v, i) => (i === date ? -1 : v)));
  const desc = best(textS.map((v, i) => (i === date || i === amount ? -1 : v)));
  if (dateS[date] < .6 || amtS[amount] < .6) return null;
  const first = parseDate(rows[0][date]) ? 0 : 1; // pula uma possível linha de título
  return { index: first - 1, map: { date, amount, desc: textS[desc] > 0 ? desc : -1, parcel: -1 }, headers: rows[0].map((_, i) => 'Coluna ' + (i + 1)) };
}

// Devolve { kind, rows, headers, map, table } — `table` permite remapear colunas na tela.
export function parseCSV(text) {
  const table = splitCSV(text.replace(/^﻿/, ''), detectDelimiter(text));
  if (!table.length) return { kind: 'csv', rows: [], table, headers: [], map: null };
  const found = findHeader(table) || guessByContent(table);
  if (!found) return { kind: 'csv', rows: [], table, headers: table[0].map((_, i) => 'Coluna ' + (i + 1)), map: null, start: 0 };
  return { kind: 'csv', table, headers: found.headers, map: found.map, start: found.index + 1, rows: rowsFrom(table, found.map, found.index + 1) };
}

export function rowsFrom(table, map, start = 0) {
  const out = [];
  for (const r of table.slice(start)) {
    const date = parseDate(r[map.date]);
    const amount = parseMoney(r[map.amount]);
    if (!date || isNaN(amount) || amount === 0) continue;
    const rawDesc = (map.desc >= 0 ? r[map.desc] : '') || 'Sem descrição';
    const parcel = (map.parcel >= 0 && parseParcel(r[map.parcel], { loose: true })) || parseParcel(rawDesc);
    out.push({ date, amount, desc: tidy(stripParcel(rawDesc)), parcel });
  }
  return out;
}

// ---------- OFX ----------

export function parseOFX(text) {
  const tag = (block, name) => (block.match(new RegExp('<' + name + '>([^<\\r\\n]*)', 'i')) || [])[1]?.trim();
  const card = /<CREDITCARDMSGSRSV1>|<CCSTMTRS>/i.test(text);
  const rows = text.split(/<STMTTRN>/i).slice(1).map(b => {
    const desc = tag(b, 'MEMO') || tag(b, 'NAME') || 'Sem descrição';
    return { date: parseDate(tag(b, 'DTPOSTED')), amount: parseMoney(tag(b, 'TRNAMT')), desc: tidy(stripParcel(desc)), parcel: parseParcel(desc), fitid: tag(b, 'FITID') };
  }).filter(r => r.date && !isNaN(r.amount) && r.amount !== 0);
  return { kind: 'ofx', card, rows };
}

export function parseFile(text, name = '') {
  return /\.(ofx|qfx)$/i.test(name) || /<OFX>|OFXHEADER/i.test(text.slice(0, 2000)) ? parseOFX(text) : parseCSV(text);
}

// "UBER *TRIP  HELP.UBER.COM" -> "Uber *Trip Help.Uber.Com"
function tidy(s) {
  const t = s.replace(/\s+/g, ' ').trim();
  return t === t.toUpperCase() ? t.toLowerCase().replace(/(^|[\s*/-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()) : t;
}

// ---------- Sinal: o que é gasto ----------

const PAYMENT_RE = /pagamento.*(fatura|cart)|pgto.*fat|fatura.*(cart|cred)|pag\.? fat|pagamentos? (valid|receb)|pagamento recebido|pagamento efetuado/i;
const INVEST_RE = /aplica[cç][aã]o|resgate|\bcdb\b|\brdb\b|tesouro|poupan[cç]a|invest|corretora/i;

// Fatura em CSV costuma listar compras como positivas; extrato e OFX, como negativas.
// Para cartão, vale o sinal da maioria das linhas.
export function spendSign(parsed, toCard) {
  if (!toCard || parsed.kind === 'ofx') return -1;
  const pos = parsed.rows.filter(r => r.amount > 0).length;
  return pos >= parsed.rows.length - pos ? 1 : -1;
}

// ---------- Categorias ----------

const RULES = [
  ['Alimentação', /ifood|ifd\*|rappi|restaur|lanch|padaria|panific|burger|mcdonald|bk |subway|pizz|sushi|cafe|cafeteria|starbucks|acai|sorvet|bar e |churrasc|food|delivery|ze delivery|esfih|pastel|hamburg/],
  ['Mercado', /supermerc|mercado(?! ?pago| ?livre)|atacad|assai|carrefour|pao de acucar|extra hiper|hortifruti|sacolao|savegnago|dia brasil|oba hort|tauste|mercearia|quitanda/],
  ['Transporte', /uber|\b99\b|99app|99 pop|cabify|posto|shell|ipiranga|petrobras|br mania|combust|estacion|pedagio|sem parar|conectcar|veloe|metro|cptm|bilhete|onibus|rodoviar|passagem|latam|gol linhas|azul linhas|buser|blablacar/],
  ['Saúde', /farma|drogar|droga|raia|pacheco|panvel|pague menos|hospital|clinic|laborat|odonto|medic|unimed|amil|psicolog|academia|smartfit|smart fit|bluefit|gympass|wellhub|totalpass/],
  ['Assinaturas', /netflix|spotify|prime video|amazon prime|disney|hbo|max\.com|globoplay|youtube|apple\.com|icloud|google one|google storage|deezer|paramount|crunchyroll|chatgpt|openai|claude|anthropic|notion|microsoft|office 365|adobe|canva|duolingo/],
  ['Compras', /amazon|mercadolivre|mercado livre|shopee|shein|aliexpress|magalu|magazine|americanas|casas bahia|renner|riachuelo|c&a|zara|centauro|netshoes|decathlon|kabum|dafiti|nike|adidas|leroy/],
  ['Lazer', /cinema|cinemark|ingresso|sympla|eventim|show|teatro|steam|playstation|xbox|nintendo|parque|balada|boate|clube|airbnb|booking|hotel|pousada/],
  ['Educação', /livrar|saraiva|curso|udemy|alura|coursera|escola|faculdade|universidade|usp|esalq|fealq|apostila|xerox|copiadora|papelaria|kindle/],
  ['Contas da casa', /aluguel|condomin|cpfl|enel|eletropaulo|energia|sabesp|semae|saae|agua e esgoto|comgas|gas |vivo|claro|tim |oi fibra|net servicos|internet|iptu|republica/],
  ['Moradia', /imobili|quinto andar|quintoandar|moveis|tok&stok|tok stok|etna/],
];
const IN_RULES = [
  ['Salário', /salario|folha|proventos de salario|pagamento de salario|estagio|bolsa/],
  ['Mesada', /mesada/],
  ['Renda extra', /freela|venda|rendimento|cashback/],
];

// Chave para reconhecer o mesmo estabelecimento entre meses.
export function merchantKey(desc) {
  return norm(stripParcel(desc))
    .replace(/^(pix (enviado|recebido)|transferencia (enviada|recebida)|compra (no )?(debito|credito|cartao)|pagamento|pag\*|mp\*|ifd\*|pg \*|ec \*)\s*/, '')
    .replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim().split(' ').slice(0, 3).join(' ');
}

// Aprende com lançamentos anteriores; cai nas regras por palavra; por fim, "Outros".
export function categorizer(db) {
  const learned = new Map();
  for (const t of [...db.tx].sort((a, b) => a.date.localeCompare(b.date))) if (t.catId && t.desc) learned.set(t.type + '|' + merchantKey(t.desc), t.catId);
  const byName = new Map(db.categories.map(c => [norm(c.name) + '|' + c.kind, c.id]));
  const find = (name, kind) => byName.get(norm(name) + '|' + kind);
  const fallback = kind => find(kind === 'in' ? 'Outras entradas' : 'Outros gastos', kind) || db.categories.find(c => c.kind === kind)?.id;
  return (desc, kind) => {
    const hit = learned.get(kind + '|' + merchantKey(desc));
    if (hit && db.categories.some(c => c.id === hit)) return hit;
    const d = norm(desc);
    for (const [name, re] of kind === 'in' ? IN_RULES : RULES) if (re.test(d)) { const id = find(name, kind); if (id) return id; }
    return fallback(kind);
  };
}

// ---------- Prévia ----------

const cents = v => Math.round(Math.abs(v) * 100);

// Monta as linhas da prévia: tipo, categoria sugerida, se já foi importada e se
// deve vir desmarcada (pagamento de fatura, aplicação).
export function buildPreview(db, parsed, { dest, sign, invKey }) {
  const toCard = dest.kind === 'card';
  const suggest = categorizer(db);
  const existing = new Set(db.tx.map(t => t.importKey).filter(Boolean));
  const seen = new Map();
  return parsed.rows.map((r, i) => {
    const spend = Math.sign(r.amount) === sign;
    const kind = spend ? 'out' : 'in';
    let note = '', skip = false, amount = Math.abs(r.amount);
    if (toCard && !spend) {
      if (PAYMENT_RE.test(norm(r.desc)) || /^pagamento/i.test(r.desc)) { note = 'Pagamento da fatura'; skip = true; }
      else { note = 'Estorno'; amount = -amount; }
    } else if (!toCard && PAYMENT_RE.test(norm(r.desc))) { note = 'Pagamento de fatura: já conta pelo cartão'; skip = true; }
    else if (!toCard && INVEST_RE.test(norm(r.desc))) { note = 'Parece aplicação ou resgate'; skip = true; }

    let closeKey = null, n = 1, total = amount;
    if (toCard) {
      closeKey = invKey;
      if (r.parcel) { n = r.parcel.n; total = Math.round(amount * n * 100) / 100; closeKey = addMonthsKey(invKey, -(r.parcel.k - 1)); }
    }
    // Parcelas: a mesma compra volta em toda fatura, com a mesma 1ª fatura.
    const base = r.parcel ? `p|${merchantKey(r.desc)}|${cents(amount)}|${n}|${closeKey}`
      : r.fitid ? `f|${dest.id}|${r.fitid}` : `${r.date}|${cents(r.amount)}|${merchantKey(r.desc)}`;
    const occ = (seen.get(base) || 0) + 1; seen.set(base, occ);
    const importKey = `${dest.id}|${base}#${occ}`;
    const dup = existing.has(importKey);
    return {
      i, date: r.date, desc: r.desc, kind: toCard ? 'out' : kind, amount, total, n, parcel: r.parcel, closeKey,
      catId: suggest(r.desc, toCard ? 'out' : kind), note, dup, on: !dup && !skip, importKey, mkey: merchantKey(r.desc),
    };
  });
}

// Fatura mais provável: a que contém a compra à vista mais recente.
export function guessInvoice(card, rows) {
  const dates = rows.filter(r => !r.parcel).map(r => r.date).sort();
  const last = dates.at(-1) || rows.map(r => r.date).sort().at(-1);
  return last ? closeKeyFor(card, last) : null;
}

const guessMethod = (desc, kind) => {
  const d = norm(desc);
  if (/\bpix\b/.test(d)) return 'pix';
  if (/boleto/.test(d) && kind === 'out') return 'boleto';
  if (/\b(ted|doc)\b|transferencia/.test(d)) return 'transferencia';
  if (/debito|compra (no )?cartao/.test(d) && kind === 'out') return 'debito';
  return null;
};

export function toTransactions(preview, dest, cur) {
  return preview.filter(p => p.on).map(p => dest.kind === 'card'
    ? { type: 'out', date: p.date, desc: p.desc, amount: p.total, n: p.n, cur, catId: p.catId, cardId: dest.id, accountId: null, closeKey: p.closeKey, fromIdx: p.parcel?.k || 1, method: 'credito', importKey: p.importKey, note: p.note === 'Estorno' ? 'Estorno' : '' }
    : { type: p.kind, date: p.date, desc: p.desc, amount: p.amount, n: 1, cur, catId: p.catId, accountId: dest.id, cardId: null, method: guessMethod(p.desc, p.kind), importKey: p.importKey, note: '' });
}
