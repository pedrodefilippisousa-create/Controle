import { html, useState, useDB, focusMonth, Money, Dot, Bars, Seg, Empty, openSheet } from '../ui.js';
import { spendByCategory, byId } from '../calc.js';
import { money, monthLabel, addMonthsKey } from '../format.js';
import { TxForm } from '../forms.js';

// Gastos de cada categoria mês a mês, terminando no mês em foco.
export function Report() {
  const db = useDB();
  const key = focusMonth.use();
  const [span, setSpan] = useState(6);
  const [open, setOpen] = useState(null);
  const base = db.settings.base;
  const cats = byId(db.categories);

  const months = Array.from({ length: span }, (_, i) => addMonthsKey(key, i - span + 1));
  const byMonth = months.map(k => Object.fromEntries(spendByCategory(db, k).map(x => [x.catId, x.value])));
  const totals = byMonth.map(m => Object.values(m).reduce((s, v) => s + v, 0));
  // Média só sobre meses com algum gasto: antes de usar o app não houve gasto nenhum.
  const active = totals.map(t => t > 0);
  const nActive = active.filter(Boolean).length;

  const ids = [...new Set(byMonth.flatMap(m => Object.keys(m)))];
  const rows = ids.map(id => {
    const series = byMonth.map(m => m[id] || 0);
    const sum = series.reduce((s, v) => s + v, 0);
    const avg = nActive ? series.reduce((s, v, i) => s + (active[i] ? v : 0), 0) / nActive : 0;
    const cur = series[span - 1];
    return { id, cat: cats[id], series, sum, avg, cur, max: Math.max(...series), delta: avg ? (cur - avg) / avg : null };
  }).sort((a, b) => b.sum - a.sum);

  const avgTotal = nActive ? totals.reduce((s, v) => s + v, 0) / nActive : 0;
  const curTotal = totals[span - 1];

  if (!rows.length) return html`<div class="page"><header class="page-head"><h1>Por categoria</h1></header>
    <${Empty} title="Ainda sem gastos para comparar" text="Lance ou importe seus gastos. Aqui aparece quanto vai para cada categoria mês a mês e o que está acima da sua média."
      action=${html`<button class="btn primary" onClick=${() => openSheet(TxForm)}>Lançar um gasto</button>`} /></div>`;

  return html`<div class="page">
    <header class="page-head"><h1>Por categoria</h1>
      <${Seg} label="Período" value=${span} onChange=${setSpan} options=${[[3, '3 meses'], [6, '6 meses'], [12, '12 meses']]} /></header>

    <section class="stat-row three">
      <div class="stat big"><span class="stat-label">Gastos em ${monthLabel(key)}</span><span class="stat-num">${money(curTotal, base)}</span></div>
      <div class="stat"><span class="stat-label">Média por mês</span><span class="stat-num">${money(avgTotal, base)}</span></div>
      <div class="stat"><span class="stat-label">Contra a média</span><span class=${'stat-num ' + (curTotal > avgTotal ? 'neg' : 'pos')}>${avgTotal ? delta((curTotal - avgTotal) / avgTotal) : '—'}</span></div>
    </section>

    <section class="panel">
      <header class="panel-head"><h2>Total por mês</h2><span class="muted small">Compras no cartão contam no mês em que a fatura vence</span></header>
      <${Bars} data=${months.map((k, i) => ({ label: monthLabel(k, true).slice(0, 3), value: totals[i], active: k === key }))} height=${110} color="var(--ink)" fmt=${v => money(v, base)} />
    </section>

    <section class="panel">
      <header class="panel-head"><h2>Categorias</h2><span class="muted small">média · ${monthLabel(key, true)} · variação</span></header>
      <ul class="cat-trend">${rows.map(r => html`<li key=${r.id}>
        <button class="ct-row" onClick=${() => setOpen(open === r.id ? null : r.id)} aria-expanded=${open === r.id}>
          <span class="ct-name"><${Dot} color=${r.cat?.color} /><span>${r.cat?.name || 'Sem categoria'}</span></span>
          <span class="spark" aria-hidden="true">${r.series.map((v, i) => html`<i class=${i === span - 1 ? 'on' : ''} style=${{ height: (r.max ? Math.max(4, (v / r.max) * 100) : 4) + '%' }}></i>`)}</span>
          <${Money} v=${r.avg} cur=${base} className="muted ct-avg" />
          <${Money} v=${r.cur} cur=${base} className="ct-cur" />
          <span class=${'ct-delta ' + (r.delta == null ? 'muted' : r.delta > 0.1 ? 'neg' : r.delta < -0.1 ? 'pos' : 'muted')}>${r.delta == null ? 'novo' : delta(r.delta)}</span>
        </button>
        ${open === r.id && html`<div class="ct-detail"><${Bars} data=${months.map((k, i) => ({ label: monthLabel(k, true).slice(0, 3), value: r.series[i], active: k === key }))} height=${90} color=${'var(--accent)'} fmt=${v => money(v, base)} />
          <ul class="rows compact">${months.map((k, i) => html`<li key=${k} class="row"><span class="grow">${monthLabel(k)}</span><${Money} v=${r.series[i]} cur=${base} /></li>`).reverse()}</ul></div>`}
      </li>`)}</ul>
    </section>
  </div>`;
}

const delta = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.round(Math.abs(v) * 100) + '%';
