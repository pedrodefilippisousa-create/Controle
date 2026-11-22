import { html, useState, useDB, focusMonth, Money, Dot, Empty, openSheet, Icon, tone } from '../ui.js';
import { monthEvents, byId } from '../calc.js';
import { money, monthLabel, dayLabel, METHOD_LABEL } from '../format.js';
import { TxForm, RecurringForm, skipOccurrence } from '../forms.js';
import { ImportForm } from '../import-form.js';

const FILTERS = [['all', 'Tudo'], ['out', 'Gastos'], ['in', 'Entradas'], ['rec', 'Fixos'], ['invoice', 'Faturas']];

export function Transactions() {
  const db = useDB();
  const key = focusMonth.use();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const base = db.settings.base;
  const cats = byId(db.categories);
  const accs = byId(db.accounts);

  // Transferências não entram no resumo, mas aparecem na lista.
  const transfers = db.tx.filter(t => t.type === 'transfer' && t.date.slice(0, 7) === key)
    .map(t => ({ id: t.id, src: 'transfer', kind: 'transfer', date: t.date, desc: t.desc, amount: t.amount, cur: t.cur, ref: t }));
  let ev = [...monthEvents(db, key), ...transfers].sort((a, b) => b.date.localeCompare(a.date));

  const needle = q.trim().toLowerCase();
  ev = ev.filter(e => {
    if (filter === 'out' && e.kind !== 'out') return false;
    if (filter === 'in' && e.kind !== 'in') return false;
    if (filter === 'rec' && e.src !== 'rec') return false;
    if (filter === 'invoice' && e.src !== 'invoice') return false;
    if (!needle) return true;
    return [e.desc, cats[e.catId]?.name, e.ref?.note, METHOD_LABEL[e.ref?.method], accs[e.ref?.accountId]?.name].join(' ').toLowerCase().includes(needle);
  });

  const tin = ev.filter(e => e.kind === 'in').reduce((s, e) => s + e.base, 0);
  const tout = ev.filter(e => e.kind === 'out').reduce((s, e) => s + e.base, 0);

  const groups = [];
  for (const e of ev) {
    const g = groups[groups.length - 1];
    if (g && g.date === e.date) g.items.push(e); else groups.push({ date: e.date, items: [e] });
  }

  const open = e => {
    if (e.src === 'tx' || e.src === 'transfer') openSheet(TxForm, { tx: e.ref });
    else if (e.src === 'rec') openSheet(RecurringForm, { rec: e.ref });
    else if (e.src === 'invoice') location.hash = '#/carteira?card=' + e.card.id + '&inv=' + e.inv.closeKey;
  };

  return html`<div class="page">
    <header class="page-head">
      <h1>Lançamentos</h1>
      <div class="head-end">
        <div class="totals">
          <span>Entradas <b class="pos">${money(tin, base)}</b></span>
          <span>Saídas <b>${money(tout, base)}</b></span>
        </div>
        <button class="btn sm" onClick=${() => openSheet(ImportForm)}>${Icon('upload', 16)} Importar</button>
      </div>
    </header>

    <div class="toolbar">
      <label class="search">${Icon('search', 18)}<input type="search" placeholder="Buscar por descrição, categoria, banco ou Pix" value=${q} onInput=${e => setQ(e.target.value)} aria-label="Buscar" /></label>
      <div class="chips scroll" role="radiogroup" aria-label="Filtro">
        ${FILTERS.map(([v, l]) => html`<button role="radio" aria-checked=${filter === v} class=${'chip' + (filter === v ? ' on' : '')} onClick=${() => setFilter(v)}>${l}</button>`)}
      </div>
    </div>

    ${groups.length === 0
      ? html`<${Empty} title=${needle || filter !== 'all' ? 'Nada encontrado' : 'Nenhum lançamento em ' + monthLabel(key)}
          text=${needle || filter !== 'all' ? 'Tente outra busca ou mude o filtro.' : 'Use o botão + para lançar um gasto, ou importe o extrato e as faturas do banco.'}
          action=${!needle && filter === 'all' && html`<button class="btn primary" onClick=${() => openSheet(TxForm)}>Novo lançamento</button>`} />`
      : groups.map(g => html`<section class="day" key=${g.date}>
        <h2 class="day-head"><span>${dayLabel(g.date)}</span><span class="muted">${money(g.items.reduce((s, e) => s + (e.kind === 'in' ? e.base : e.kind === 'out' ? -e.base : 0), 0), base, { sign: true })}</span></h2>
        <ul class="tx-list">${g.items.map(e => {
          const cat = cats[e.catId];
          const meta = e.src === 'invoice' ? `${e.inv.items.length} ${e.inv.items.length === 1 ? 'compra' : 'compras'}`
            : e.src === 'transfer' ? [METHOD_LABEL[e.ref.method], `${accs[e.ref.accountId]?.name || '?'} → ${accs[e.ref.toAccountId]?.name || '?'}`].filter(Boolean).join(' · ')
            : [cat?.name, e.src === 'rec' ? (e.sub ? 'assinatura' : 'fixo') : null, METHOD_LABEL[e.ref?.method], accs[e.accountId]?.name].filter(Boolean).join(' · ');
          return html`<li key=${e.id} class="tx">
            <button class="tx-main" onClick=${() => open(e)}>
              <span class="tx-ico" style=${{ '--c': e.src === 'invoice' ? 'var(--ink-3)' : tone(cat?.color) }}>${Icon(e.src === 'invoice' ? 'card' : e.src === 'rec' ? 'repeat' : e.kind === 'transfer' ? 'swap' : e.kind === 'in' ? 'arrowDown' : 'arrowUp', 16)}</span>
              <span class="tx-text"><span class="tx-desc">${e.desc}</span><span class="tx-meta">${meta}</span></span>
              <span class=${'tx-amt' + (e.kind === 'in' ? ' pos' : '')}>${e.kind === 'out' ? '−' : e.kind === 'in' ? '+' : ''}${money(e.amount, e.cur)}</span>
            </button>
            ${e.src === 'rec' && html`<button class="icon-btn tx-skip" title="Pular este mês" aria-label=${'Pular ' + e.desc + ' neste mês'} onClick=${() => skipOccurrence(e.ref, key)}>${Icon('x', 16)}</button>`}
          </li>`;
        })}</ul>
      </section>`)}
  </div>`;
}
