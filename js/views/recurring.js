import { html, useDB, Money, Empty, openSheet, Icon } from '../ui.js';
import { nextOccurrence, toBase, byId } from '../calc.js';
import { money, shortDate } from '../format.js';
import { RecurringForm } from '../forms.js';

const FREQ_LABEL = { 1: 'mensal', 3: 'trimestral', 6: 'semestral', 12: 'anual' };

function Group({ title, items, db, empty, preset }) {
  const base = db.settings.base;
  const cats = byId(db.categories);
  const accs = byId(db.accounts);
  const cards = byId(db.cards);
  const active = items.filter(r => r.active !== false);
  const monthly = active.reduce((s, r) => s + toBase(db, r.amount, r.cur) / (r.freq || 1), 0);
  return html`<section class="panel">
    <header class="panel-head"><h2>${title}</h2><button class="btn sm" onClick=${() => openSheet(RecurringForm, { preset })}>${Icon('plus', 16)} Adicionar</button></header>
    ${items.length === 0 ? html`<p class="muted">${empty}</p>` : html`
      <ul class="rows">${items.map(r => {
        const next = nextOccurrence(r);
        const where = r.cardId ? cards[r.cardId]?.name : accs[r.accountId]?.name;
        return html`<li key=${r.id}><button class=${'row-btn' + (r.active === false ? ' paused' : '')} onClick=${() => openSheet(RecurringForm, { rec: r })}>
          <span class="grow"><span>${r.desc}</span>
            <span class="muted small block">${[FREQ_LABEL[r.freq] || `a cada ${r.freq} meses`, 'dia ' + r.day, where, cats[r.catId]?.name].filter(Boolean).join(' · ')}</span></span>
          <span class="right">
            <${Money} v=${r.amount} cur=${r.cur} />
            <span class="muted small block">${r.active === false ? 'Pausado' : next ? 'próximo ' + shortDate(next) : 'Encerrado'}</span>
          </span>
        </button></li>`;
      })}</ul>
      <div class="sum-line"><span>Equivale por mês</span><b>${money(monthly, base)}</b></div>
      <div class="sum-line muted"><span>Por ano</span><span>${money(monthly * 12, base)}</span></div>`}
  </section>`;
}

export function Recurring() {
  const db = useDB();
  const rin = db.recurring.filter(r => r.kind === 'in');
  const rout = db.recurring.filter(r => r.kind === 'out' && !r.sub);
  const subs = db.recurring.filter(r => r.kind === 'out' && r.sub);
  return html`<div class="page">
    <header class="page-head"><h1>Fixos</h1></header>
    <p class="lead">Tudo o que se repete. Cada item entra sozinho nos meses certos, então não precisa lançar de novo. Se num mês não aconteceu, toque no × ao lado dele em Lançamentos.</p>
    <div class="grid">
      <${Group} title="Rendas fixas" items=${rin} db=${db} empty="Mesada, salário, bolsa, estágio." preset=${{ kind: 'in' }} />
      <${Group} title="Contas fixas" items=${rout} db=${db} empty="Aluguel, república, academia, plano de celular." preset=${{ kind: 'out' }} />
      <${Group} title="Assinaturas" items=${subs} db=${db} empty="Streaming, música, iCloud, apps." preset=${{ kind: 'out', sub: true }} />
    </div>
  </div>`;
}
