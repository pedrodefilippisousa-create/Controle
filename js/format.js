// Formatação e datas. Datas sempre como string ISO local (YYYY-MM-DD).

export const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const MONTHS_SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

const LOCALES = { BRL: 'pt-BR', USD: 'en-US', EUR: 'de-DE', GBP: 'en-GB' };
const fmtCache = {};

export function money(v, cur = 'BRL', opts = {}) {
  const key = cur + (opts.compact ? 'c' : '') + (opts.sign ? 's' : '');
  if (!fmtCache[key]) {
    try {
      fmtCache[key] = new Intl.NumberFormat(LOCALES[cur] || 'pt-BR', {
        style: 'currency', currency: cur,
        notation: opts.compact ? 'compact' : 'standard',
        maximumFractionDigits: opts.compact ? 1 : 2,
        signDisplay: opts.sign ? 'exceptZero' : 'auto',
      });
    } catch {
      fmtCache[key] = { format: n => cur + ' ' + n.toFixed(2) };
    }
  }
  return fmtCache[key].format(v || 0);
}

export function num(v, digits = 2) {
  return new Intl.NumberFormat('pt-BR', { maximumFractionDigits: digits }).format(v || 0);
}

export function pct(v, digits = 1) {
  return new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: digits, signDisplay: 'exceptZero' }).format(v || 0);
}

// Aceita "1.234,56", "1234.56", "1234,5", "R$ 12"
export function parseAmount(s) {
  if (typeof s === 'number') return s;
  if (!s) return 0;
  let t = String(s).replace(/[^\d.,-]/g, '');
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  const n = parseFloat(t);
  return isFinite(n) ? n : 0;
}

export function amountInput(v) {
  if (v === undefined || v === null || v === '') return '';
  return String(v).replace('.', ',');
}

const pad = n => String(n).padStart(2, '0');
export const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => iso(new Date());
export const monthOf = isoDate => isoDate.slice(0, 7);
export const thisMonth = () => today().slice(0, 7);

export function parseISO(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d || 1);
}

export function addMonthsKey(key, n) {
  const [y, m] = key.split('-').map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}`;
}

export function monthDiff(a, b) {
  const [ya, ma] = a.split('-').map(Number);
  const [yb, mb] = b.split('-').map(Number);
  return (yb - ya) * 12 + (mb - ma);
}

export function daysInMonth(key) {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

// Dia do mês limitado ao último dia (dia 31 em fevereiro vira 28/29)
export function dateInMonth(key, day) {
  return `${key}-${pad(Math.min(day, daysInMonth(key)))}`;
}

export function monthLabel(key, short = false) {
  const [y, m] = key.split('-').map(Number);
  const name = (short ? MONTHS_SHORT : MONTHS)[m - 1];
  return y === new Date().getFullYear() ? name : `${name} ${short ? String(y).slice(2) : y}`;
}

export function dayLabel(isoDate) {
  const t = today();
  if (isoDate === t) return 'Hoje';
  const y = new Date(); y.setDate(y.getDate() - 1);
  if (isoDate === iso(y)) return 'Ontem';
  const d = parseISO(isoDate);
  const wd = d.toLocaleDateString('pt-BR', { weekday: 'long' });
  return `${wd}, ${d.getDate()} de ${MONTHS[d.getMonth()]}`;
}

export function shortDate(isoDate) {
  const d = parseISO(isoDate);
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;
}

// Formas de pagamento por tipo de lançamento. Crédito = cartão; as demais saem de um banco (conta).
export const METHODS = {
  out: [['pix', 'Pix'], ['debito', 'Débito'], ['credito', 'Crédito'], ['dinheiro', 'Dinheiro'], ['boleto', 'Boleto']],
  in: [['pix', 'Pix'], ['transferencia', 'Transferência'], ['dinheiro', 'Dinheiro']],
  transfer: [['pix', 'Pix'], ['transferencia', 'TED/DOC']],
};
export const METHOD_LABEL = Object.fromEntries(Object.values(METHODS).flat());

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
