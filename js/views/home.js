import { html, useDB, focusMonth, Money, Donut, PairBars, Progress, Dot, Empty, openSheet, Icon, rankTone } from '../ui.js';
import { monthSummary, spendByCategory, history, upcoming, accountBalance, netWorth, budgetUsage, byId, toBase } from '../calc.js';
import { money, monthLabel, shortDate, thisMonth } from '../format.js';
import { TxForm, RecurringForm, AccountForm } from '../forms.js';

const BUCKETS = [
  ['fixos', 'Fixos', 'var(--seg-fixos)'],
  ['cartao', 'Cartão', 'var(--seg-cartao)'],
  ['variaveis', 'Do dia a dia', 'var(--seg-dia)'],
  ['investido', 'Investido', 'var(--seg-invest)'],
];

// A régua: a renda do mês dividida em para onde o dinheiro foi.
function Ruler({ s, base }) {
  const total = Math.max(s.renda, s.gastos + s.investido);
  const over = s.sobra < 0;
  const w = v => (total ? (v / total) * 100 : 0) + '%';
  return html`<div class="ruler">
    <div class="ruler-bar" role="img" aria-label="Divisão da renda do mês">
      ${BUCKETS.map(([k, , c]) => s[k] > 0 && html`<span key=${k} style=${{ width: w(s[k]), background: c }}></span>`)}
      ${!over && s.sobra > 0 && html`<span class="ruler-free" style=${{ width: w(s.sobra) }}></span>`}
    </div>
    ${over && s.renda > 0 && html`<div class="ruler-income" style=${{ width: w(s.renda) }}><span>renda</span></div>`}
    <ul class="ruler-legend">
      ${BUCKETS.map(([k, label, c]) => html`<li key=${k}><${Dot} color=${c} /><span>${label}</span><b>${money(s[k], base)}</b></li>`)}
      <li><span class="dot ruler-free-dot" aria-hidden="true"></span><span>${over ? 'Faltou' : 'Sobra'}</span><b class=${over ? 'neg' : ''}>${money(Math.abs(s.sobra), base)}</b></li>
    </ul>
  </div>`;
}

// Média só dos meses com movimento, para meses antes de começar a usar o app não puxarem para baixo.
const avgSpend = hist => {
  const active = hist.filter(h => h.gastos || h.renda);
  return active.length ? active.reduce((t, h) => t + h.gastos, 0) / active.length : 0;
};

export function Home() {
  const db = useDB();
  const key = focusMonth.use();
  const base = db.settings.base;
  const s = monthSummary(db, key);
  const cats = byId(db.categories);
  const spend = spendByCategory(db, key);
  const spendTotal = spend.reduce((t, x) => t + x.value, 0);
  const hist = history(db, key, 6);
  const next = key === thisMonth() ? upcoming(db, 30).slice(0, 6) : [];
  const nw = netWorth(db);
  const budgets = budgetUsage(db, key).sort((a, b) => b.ratio - a.ratio).slice(0, 4);
  const isEmpty = !db.tx.length && !db.recurring.length;

  return html`<div class="page home">
    <section class="hero">
      <p class="hero-label">${s.sobra < 0 ? 'Gastos acima da renda em' : 'Sobra de'} ${monthLabel(key)}</p>
      <p class=${'hero-num' + (s.sobra < 0 ? ' neg' : '')}>${money(Math.abs(s.sobra), base)}</p>
      <p class="hero-sub">Renda de <b>${money(s.renda, base)}</b>, gastos de <b>${money(s.gastos, base)}</b>${s.investido > 0 ? html`, investiu <b>${money(s.investido, base)}</b>` : ''}</p>
      ${s.renda + s.gastos > 0 ? html`<${Ruler} s=${s} base=${base} />` : null}
      ${isEmpty && html`<div class="hero-start">
        <p>Para começar, cadastre o que entra todo mês e lance seus gastos.</p>
        <div class="btn-row">
          <button class="btn primary" onClick=${() => openSheet(RecurringForm, { preset: { kind: 'in' } })}>Cadastrar renda fixa</button>
          <button class="btn" onClick=${() => openSheet(TxForm)}>Lançar um gasto</button>
        </div>
      </div>`}
    </section>

    <div class="grid">
      <section class="panel">
        <header class="panel-head"><h2>Para onde foi</h2><a href="#/categorias" class="link">Ver por mês</a></header>
        ${spend.length ? html`<div class="cat-split">
          <${Donut} data=${spend.map((x, i) => ({ value: x.value, color: rankTone(i), label: cats[x.catId]?.name || 'Sem categoria' }))}>
            <span class="donut-num">${money(spendTotal, base, { compact: true })}</span><span class="donut-cap">em gastos</span>
          <//>
          <ul class="cat-list">${spend.slice(0, 7).map((x, i) => html`<li key=${x.catId}>
            <${Dot} color=${rankTone(i)} /><span class="grow">${cats[x.catId]?.name || 'Sem categoria'}</span>
            <span class="muted small">${Math.round((x.value / spendTotal) * 100)}%</span><${Money} v=${x.value} cur=${base} />
          </li>`)}</ul>
        </div>` : html`<${Empty} title="Nenhum gasto neste mês" />`}
      </section>

      <section class="panel">
        <header class="panel-head"><h2>Últimos 6 meses</h2>
          <span class="legend"><span><i class="lg-a"></i>Renda</span><span><i class="lg-b"></i>Gastos</span></span></header>
        <${PairBars} data=${hist.map(h => ({ label: monthLabel(h.key, true), a: h.renda, b: h.gastos, active: h.key === key }))} fmt=${v => money(v, base, { compact: true })} />
        <p class="muted small">Média de gastos: ${money(avgSpend(hist), base)} por mês</p>
      </section>

      <section class="panel">
        <header class="panel-head"><h2>Contas</h2><button class="link" onClick=${() => openSheet(AccountForm)}>Adicionar</button></header>
        <ul class="rows">${db.accounts.map(a => {
          const bal = accountBalance(db, a);
          return html`<li key=${a.id}><button class="row-btn" onClick=${() => openSheet(AccountForm, { acc: a })}>
            <span class="grow">${a.name}</span><${Money} v=${bal} cur=${a.cur} className=${bal < 0 ? 'neg' : ''} /></button></li>`;
        })}</ul>
        <dl class="networth">
          <div><dt>Em contas</dt><dd>${money(nw.cash, base)}</dd></div>
          <div><dt>Investido</dt><dd>${money(nw.inv, base)}</dd></div>
          <div><dt>Cartão a pagar</dt><dd class=${nw.debt > 0 ? 'neg' : ''}>${nw.debt > 0 ? '−' : ''}${money(nw.debt, base)}</dd></div>
          <div class="nw-total"><dt>Patrimônio</dt><dd>${money(nw.total, base)}</dd></div>
        </dl>
      </section>

      ${next.length > 0 && html`<section class="panel">
        <header class="panel-head"><h2>Próximos 30 dias</h2><a href="#/fixos" class="link">Ver fixos</a></header>
        <ul class="rows">${next.map(n => html`<li key=${n.id} class="row">
          <span class="date-chip">${shortDate(n.date)}</span><span class="grow">${n.desc}<span class="muted small"> · ${n.kind}</span></span><${Money} v=${n.amount} cur=${base} />
        </li>`)}</ul>
        <p class="muted small">Total: ${money(next.reduce((t, n) => t + n.amount, 0), base)}</p>
      </section>`}

      ${budgets.length > 0 && html`<section class="panel">
        <header class="panel-head"><h2>Limites do mês</h2><a href="#/planejamento" class="link">Ajustar</a></header>
        <ul class="budgets">${budgets.map(b => html`<li key=${b.id}>
          <div class="budget-line"><span>${cats[b.catId]?.name}</span><span class=${b.ratio > 1 ? 'neg' : 'muted'}>${money(b.spent, base)} de ${money(b.limit, base)}</span></div>
          <${Progress} ratio=${b.ratio} color=${cats[b.catId]?.color} label=${cats[b.catId]?.name} />
        </li>`)}</ul>
      </section>`}
    </div>
  </div>`;
}
