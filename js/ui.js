// Componentes compartilhados: hooks do store, folhas (modais), toasts,
// campos de formulário, gráficos em SVG e ícones.

import { html, useState, useEffect, useRef, useLayoutEffect } from './vendor/preact-htm.js';
import { getDB, subscribe } from './store.js';
import { money, amountInput, parseAmount, thisMonth } from './format.js';

export { html, useState, useEffect, useRef };

// ---------- Hooks ----------

export function useDB() {
  const [db, set] = useState(getDB());
  useEffect(() => subscribe(set), []);
  return db;
}

function bus(initial) {
  let value = initial;
  const subs = new Set();
  return {
    get: () => value,
    set: v => { value = typeof v === 'function' ? v(value) : v; subs.forEach(f => f(value)); },
    use() {
      const [v, set] = useState(value);
      useEffect(() => { subs.add(set); return () => subs.delete(set); }, []);
      return v;
    },
  };
}

// Mês em foco, compartilhado entre as telas.
export const focusMonth = bus(thisMonth());

// ---------- Folhas (modal no desktop, bottom sheet no celular) ----------

const sheets = bus([]);
let sheetSeq = 0;

export function openSheet(Comp, props = {}) {
  const id = ++sheetSeq;
  sheets.set(s => [...s, { id, Comp, props }]);
  return id;
}
export function closeSheet(id) {
  sheets.set(s => (id ? s.filter(x => x.id !== id) : s.slice(0, -1)));
}

export function SheetHost() {
  const stack = sheets.use();
  useEffect(() => {
    document.body.classList.toggle('locked', stack.length > 0);
    const onKey = e => { if (e.key === 'Escape' && stack.length) closeSheet(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [stack.length]);
  return stack.map(({ id, Comp, props }) => html`
    <div class="scrim" key=${id} onClick=${e => e.target === e.currentTarget && closeSheet(id)}>
      <${Comp} ...${props} close=${() => closeSheet(id)} />
    </div>`);
}

export function Sheet({ title, close, children, footer, wide }) {
  const ref = useRef();
  useEffect(() => {
    const el = ref.current?.querySelector('[autofocus], input, select, textarea, button:not(.sheet-x)');
    if (el && window.matchMedia('(hover: hover)').matches) el.focus();
  }, []);
  return html`
    <section class=${'sheet' + (wide ? ' wide' : '')} role="dialog" aria-modal="true" aria-label=${title} ref=${ref}>
      <div class="sheet-grip" aria-hidden="true"></div>
      <header class="sheet-head">
        <h2>${title}</h2>
        <button class="icon-btn sheet-x" onClick=${close} aria-label="Fechar">${Icon('x')}</button>
      </header>
      <div class="sheet-body">${children}</div>
      ${footer && html`<footer class="sheet-foot">${footer}</footer>`}
    </section>`;
}

function ConfirmSheet({ close, message, detail, ok, danger, resolve }) {
  const done = v => { resolve(v); close(); };
  return html`<${Sheet} title=${message} close=${() => done(false)} footer=${html`
      <button class="btn" onClick=${() => done(false)}>Cancelar</button>
      <button class=${'btn ' + (danger ? 'danger' : 'primary')} onClick=${() => done(true)}>${ok}</button>`}>
    ${detail && html`<p class="muted">${detail}</p>`}
  <//>`;
}

export function ask(message, { detail, ok = 'Confirmar', danger = false } = {}) {
  return new Promise(resolve => openSheet(ConfirmSheet, { message, detail, ok, danger, resolve }));
}

// ---------- Toast ----------

const toasts = bus([]);
export function toast(text, action) {
  const id = Math.random();
  toasts.set(t => [...t, { id, text, action }]);
  setTimeout(() => toasts.set(t => t.filter(x => x.id !== id)), action ? 5000 : 2800);
}
export function ToastHost() {
  const list = toasts.use();
  return html`<div class="toasts" role="status" aria-live="polite">
    ${list.map(t => html`<div class="toast" key=${t.id}>
      <span>${t.text}</span>
      ${t.action && html`<button onClick=${() => { t.action.run(); toasts.set(x => x.filter(y => y.id !== t.id)); }}>${t.action.label}</button>`}
    </div>`)}
  </div>`;
}

// ---------- Formulário ----------

export function Field({ label, hint, children, className = '' }) {
  return html`<label class=${'field ' + className}><span class="field-label">${label}</span>${children}${hint && html`<span class="field-hint">${hint}</span>`}</label>`;
}

// <select> controlado: o Preact aplica `value` antes de as <option> existirem no
// primeiro render, e o campo aparece vazio. Reaplicamos depois de montar.
export function Select({ value, children, ...props }) {
  const ref = useRef();
  useLayoutEffect(() => { if (ref.current) ref.current.value = value ?? ''; });
  return html`<select ref=${ref} value=${value} ...${props}>${children}</select>`;
}

export function AmountInput({ value, onInput, cur = 'BRL', big, autofocus, id }) {
  const [text, setText] = useState(amountInput(value));
  const sym = { BRL: 'R$', USD: 'US$', EUR: '€', GBP: '£' }[cur] || cur;
  return html`<div class=${'amount' + (big ? ' big' : '')}>
    <span class="amount-sym">${sym}</span>
    <input id=${id} inputmode="decimal" autocomplete="off" placeholder="0,00" value=${text} autofocus=${autofocus}
      onInput=${e => { setText(e.target.value); onInput(parseAmount(e.target.value)); }} />
  </div>`;
}

export function Seg({ value, options, onChange, label }) {
  return html`<div class="seg" role="radiogroup" aria-label=${label}>
    ${options.map(([v, l]) => html`<button type="button" role="radio" aria-checked=${value === v} class=${value === v ? 'on' : ''} onClick=${() => onChange(v)}>${l}</button>`)}
  </div>`;
}

export function Toggle({ checked, onChange, label }) {
  return html`<label class="toggle"><input type="checkbox" checked=${checked} onChange=${e => onChange(e.target.checked)} /><span class="toggle-track" aria-hidden="true"></span><span>${label}</span></label>`;
}

// ---------- Exibição ----------

export function Money({ v, cur, sign, compact, className = '' }) {
  const cls = sign ? (v > 0 ? ' pos' : v < 0 ? ' neg' : '') : '';
  return html`<span class=${'money' + cls + ' ' + className}>${money(v, cur, { sign, compact })}</span>`;
}

// As cores gravadas em categorias, cartões e metas são os hex da paleta original.
// Na tela viram tons do tema (--t0 é o destaque, o resto são cinzas).
const LEGACY = ['#1F6B4A', '#2F6F9F', '#D99A1E', '#7A4E8C', '#B9412B', '#3E8E8A', '#8C6A3F', '#5B6EC2', '#A8487A', '#6E8B3D', '#C26A1F', '#4A5A66'];
export const tone = c => {
  const i = LEGACY.indexOf(c);
  return i >= 0 ? `var(--t${i % 6})` : c || 'var(--ink-3)';
};

// Gráficos de fatias: a cor segue a posição (maior = destaque, depois do mais forte
// ao mais apagado), para fatias vizinhas nunca repetirem tom.
const RANK = ['var(--t0)', 'var(--t1)', 'var(--t4)', 'var(--t2)', 'var(--t3)', 'var(--t5)'];
export const rankTone = i => RANK[Math.min(i, RANK.length - 1)];

export function Dot({ color }) {
  return html`<span class="dot" style=${{ background: tone(color) }} aria-hidden="true"></span>`;
}

export function Progress({ ratio, color, label }) {
  const over = ratio > 1;
  return html`<div class=${'progress' + (over ? ' over' : '')} role="progressbar" aria-label=${label} aria-valuenow=${Math.round(ratio * 100)} aria-valuemin="0" aria-valuemax="100">
    <span style=${{ width: Math.min(100, ratio * 100) + '%', background: over ? undefined : color && tone(color) }}></span>
  </div>`;
}

export function Empty({ title, text, action }) {
  return html`<div class="empty"><p class="empty-title">${title}</p>${text && html`<p class="muted">${text}</p>`}${action}</div>`;
}

// Rosca simples: [{value, color, label}]
export function Donut({ data, size = 168, thick = 22, children }) {
  const total = data.reduce((s, d) => s + d.value, 0);
  const r = (size - thick) / 2, c = 2 * Math.PI * r;
  let acc = 0;
  return html`<div class="donut" style=${{ width: size + 'px', height: size + 'px' }}>
    <svg viewBox=${`0 0 ${size} ${size}`} width=${size} height=${size} role="img" aria-label="Distribuição">
      <circle cx=${size / 2} cy=${size / 2} r=${r} fill="none" stroke="var(--surface-2)" stroke-width=${thick} />
      ${total > 0 && data.map(d => {
        const len = (d.value / total) * c;
        const el = html`<circle cx=${size / 2} cy=${size / 2} r=${r} fill="none" stroke=${tone(d.color)} stroke-width=${thick}
          stroke-dasharray=${`${Math.max(0, len - 2)} ${c}`} stroke-dashoffset=${-acc} transform=${`rotate(-90 ${size / 2} ${size / 2})`}><title>${d.label}</title></circle>`;
        acc += len;
        return el;
      })}
    </svg>
    <div class="donut-center">${children}</div>
  </div>`;
}

// Barras pareadas por mês: [{label, a, b, active}]
export function PairBars({ data, height = 140, aLabel = 'Entradas', bLabel = 'Gastos', fmt = v => money(v, 'BRL', { compact: true }) }) {
  const max = Math.max(1, ...data.flatMap(d => [d.a, d.b]));
  return html`<div class="pairbars" style=${{ '--h': height + 'px' }}>
    ${data.map(d => html`<div class=${'pb-col' + (d.active ? ' active' : '')} key=${d.label}>
      <div class="pb-bars">
        <span class="pb-a" style=${{ height: (d.a / max) * 100 + '%' }} title=${`${aLabel}: ${fmt(d.a)}`}></span>
        <span class="pb-b" style=${{ height: (d.b / max) * 100 + '%' }} title=${`${bLabel}: ${fmt(d.b)}`}></span>
      </div>
      <span class="pb-label">${d.label}</span>
    </div>`)}
  </div>`;
}

export function Bars({ data, height = 120, color = 'var(--leaf)', fmt = v => money(v, 'BRL', { compact: true }) }) {
  const max = Math.max(1, ...data.map(d => d.value));
  return html`<div class="pairbars single" style=${{ '--h': height + 'px' }}>
    ${data.map(d => html`<div class=${'pb-col' + (d.active ? ' active' : '')} key=${d.label}>
      <div class="pb-bars"><span class="pb-a" style=${{ height: (d.value / max) * 100 + '%', background: color }} title=${fmt(d.value)}></span></div>
      <span class="pb-label">${d.label}</span>
    </div>`)}
  </div>`;
}

// ---------- Ícones (traço 1.75, 24px) ----------

const P = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  list: 'M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01',
  card: 'M3 6.5A1.5 1.5 0 0 1 4.5 5h15A1.5 1.5 0 0 1 21 6.5v11a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5zM3 10h18M7 15h3',
  repeat: 'M17 2l3 3-3 3M4 11V9a4 4 0 0 1 4-4h12M7 22l-3-3 3-3M20 13v2a4 4 0 0 1-4 4H4',
  target: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 12h.01',
  trend: 'M3 17l6-6 4 4 8-8M15 7h6v6',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  upload: 'M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  plus: 'M12 5v14M5 12h14',
  x: 'M6 6l12 12M18 6 6 18',
  left: 'M15 18l-6-6 6-6',
  right: 'M9 18l6-6-6-6',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  cloud: 'M17.5 19a4.5 4.5 0 1 0-1.4-8.8A6 6 0 0 0 4.5 12 3.5 3.5 0 0 0 6 19z',
  wallet: 'M20 7V5a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a2 2 0 0 1-2-2V6M17 13.5h.01',
  edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  arrowUp: 'M12 19V5M5 12l7-7 7 7',
  arrowDown: 'M12 5v14M19 12l-7 7-7-7',
  swap: 'M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7',
};

export function Icon(name, size = 20) {
  return html`<svg class="ic" width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d=${P[name]} /></svg>`;
}
