import { html, useState, useEffect, useDB, Money, Progress, Dot, Empty, openSheet, Icon, tone } from '../ui.js';
import { accountBalance, invoices, cardUsed, byId, toBase } from '../calc.js';
import { money, monthLabel, shortDate, thisMonth, today } from '../format.js';
import { TxForm, CardForm, AccountForm } from '../forms.js';
import { ImportForm } from '../import-form.js';

const ACC_TYPES = { corrente: 'Conta corrente', poupanca: 'Poupança / reserva', dinheiro: 'Dinheiro', corretora: 'Corretora', outro: 'Outra' };
const STATUS = { aberta: 'Aberta', fechada: 'Fechada', paga: 'Paga' };

export function Wallet({ params }) {
  const db = useDB();
  const base = db.settings.base;
  const [cardId, setCardId] = useState(params.card || db.cards[0]?.id);
  const card = db.cards.find(c => c.id === cardId) || db.cards[0];
  const invs = card ? invoices(db, card) : [];
  const current = invs.find(i => i.status === 'aberta') || invs[invs.length - 1];
  const [invKey, setInvKey] = useState(params.inv || null);
  useEffect(() => { if (params.card) setCardId(params.card); if (params.inv) setInvKey(params.inv); }, [params.card, params.inv]);
  useEffect(() => { if (!params.inv) setInvKey(null); }, [cardId]);

  const inv = invs.find(i => i.closeKey === invKey) || current;
  const idx = inv ? invs.indexOf(inv) : -1;
  const cats = byId(db.categories);
  const totalCash = db.accounts.reduce((s, a) => s + toBase(db, accountBalance(db, a), a.cur), 0);

  return html`<div class="page">
    <header class="page-head"><h1>Contas e cartões</h1></header>

    <section class="panel">
      <header class="panel-head"><h2>Contas</h2><button class="btn sm" onClick=${() => openSheet(AccountForm)}>${Icon('plus', 16)} Conta</button></header>
      <ul class="rows">${db.accounts.map(a => {
        const bal = accountBalance(db, a);
        return html`<li key=${a.id}><button class="row-btn" onClick=${() => openSheet(AccountForm, { acc: a })}>
          <span class="grow"><span>${a.name}</span><span class="muted small block">${ACC_TYPES[a.type] || ''}</span></span>
          <${Money} v=${bal} cur=${a.cur} className=${bal < 0 ? 'neg' : ''} /></button></li>`;
      })}</ul>
      <div class="sum-line"><span>Total em contas</span><b>${money(totalCash, base)}</b></div>
      <button class="link" onClick=${() => openSheet(TxForm, { preset: { type: 'transfer' } })}>Transferir entre contas</button>
    </section>

    <section class="cards-sec">
      <header class="panel-head"><h2>Cartões de crédito</h2><button class="btn sm" onClick=${() => openSheet(CardForm)}>${Icon('plus', 16)} Cartão</button></header>
      ${db.cards.length === 0 ? html`<${Empty} title="Nenhum cartão cadastrado" text="Cadastre seu cartão com os dias de fechamento e vencimento. As compras parceladas entram sozinhas nas faturas certas." action=${html`<button class="btn primary" onClick=${() => openSheet(CardForm)}>Cadastrar cartão</button>`} />` : html`
      <div class="card-strip" role="tablist" aria-label="Cartões">
        ${db.cards.map(c => {
          const used = cardUsed(db, c);
          return html`<button role="tab" aria-selected=${c.id === card.id} key=${c.id} class=${'plastic' + (c.id === card.id ? ' on' : '')} style=${{ '--c': c.color }} onClick=${() => setCardId(c.id)}>
            <span class="plastic-name">${c.name}</span>
            <span class="plastic-used">${money(used, base)}</span>
            <span class="plastic-limit">${c.limit ? `de ${money(c.limit, base, { compact: true })} de limite` : 'Sem limite cadastrado'}</span>
            ${c.limit > 0 && html`<span class="plastic-bar"><span style=${{ width: Math.min(100, (used / c.limit) * 100) + '%' }}></span></span>`}
          </button>`;
        })}
      </div>

      <div class="panel invoice">
        <div class="inv-nav">
          <button class="icon-btn" disabled=${idx <= 0} onClick=${() => setInvKey(invs[idx - 1].closeKey)} aria-label="Fatura anterior">${Icon('left')}</button>
          <div class="inv-title">
            ${inv ? html`<span class="inv-month">Fatura de ${monthLabel(inv.due.slice(0, 7))}</span>
              <span class="muted small">Fecha ${shortDate(inv.close)} · vence ${shortDate(inv.due)} · <span class=${'status s-' + inv.status}>${STATUS[inv.status]}</span></span>`
              : html`<span class="inv-month">Sem faturas</span>`}
          </div>
          <button class="icon-btn" disabled=${idx < 0 || idx >= invs.length - 1} onClick=${() => setInvKey(invs[idx + 1].closeKey)} aria-label="Próxima fatura">${Icon('right')}</button>
        </div>
        ${inv && html`<p class="inv-total">${money(inv.total, base)}</p>`}
        <div class="btn-row">
          <button class="btn primary sm" onClick=${() => openSheet(TxForm, { preset: { cardId: card.id } })}>${Icon('plus', 16)} Compra no ${card.name}</button>
          <button class="btn sm" onClick=${() => openSheet(ImportForm, { cardId: card.id, invKey: inv?.closeKey })}>${Icon('upload', 16)} Importar fatura</button>
          <button class="btn sm" onClick=${() => openSheet(CardForm, { card })}>${Icon('edit', 16)} Editar cartão</button>
        </div>
        ${inv ? html`<ul class="tx-list">${inv.items.map(it => {
          const cat = cats[it.catId];
          return html`<li key=${it.key} class="tx"><button class="tx-main" onClick=${() => it.txId && openSheet(TxForm, { tx: db.tx.find(t => t.id === it.txId) })}>
            <span class="tx-ico" style=${{ '--c': tone(cat?.color) }}>${Icon(it.rec ? 'repeat' : 'card', 16)}</span>
            <span class="tx-text"><span class="tx-desc">${it.desc}</span><span class="tx-meta">${[shortDate(it.date), cat?.name, it.n > 1 ? `parcela ${it.idx} de ${it.n}` : it.rec ? 'fixo' : null].filter(Boolean).join(' · ')}</span></span>
            <span class="tx-amt">${money(it.amount, it.cur)}</span>
          </button></li>`;
        })}</ul>` : html`<p class="muted">Lance a primeira compra neste cartão.</p>`}
      </div>

      ${invs.filter(i => i.due >= today()).length > 1 && html`<section class="panel">
        <header class="panel-head"><h2>Faturas futuras</h2></header>
        <p class="muted small">Parcelas que já estão comprometidas.</p>
        <ul class="rows">${invs.filter(i => i.due >= today()).map(i => html`<li key=${i.closeKey}><button class="row-btn" onClick=${() => setInvKey(i.closeKey)}>
          <span class="grow">${monthLabel(i.due.slice(0, 7))}</span><span class="muted small">${i.items.length} itens</span><${Money} v=${i.total} cur=${base} /></button></li>`)}</ul>
      </section>`}
      `}
    </section>
  </div>`;
}
