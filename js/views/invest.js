import { html, useState, useDB, Money, Donut, Dot, Empty, openSheet, Sheet, Field, AmountInput, toast, Icon, rankTone } from '../ui.js';
import { portfolio, toBase } from '../calc.js';
import { getDB, upsertMany } from '../store.js';
import { money, num, pct, shortDate, today } from '../format.js';
import { AssetForm, OpForm } from '../forms.js';

function PricesForm({ close }) {
  const db = getDB();
  const [prices, setPrices] = useState(Object.fromEntries(db.assets.map(a => [a.id, a.price])));
  const save = () => {
    upsertMany('assets', db.assets.map(a => ({ ...a, price: prices[a.id] || a.price, priceAt: prices[a.id] !== a.price ? today() : a.priceAt })));
    toast('Preços atualizados'); close();
  };
  return html`<${Sheet} title="Atualizar preços" close=${close} footer=${html`<button class="btn" onClick=${close}>Cancelar</button><button class="btn primary" onClick=${save}>Salvar preços</button>`}>
    <p class="muted small">Digite o preço de hoje de cada ativo. O resultado da carteira passa a ser calculado com eles.</p>
    ${db.assets.map(a => html`<${Field} key=${a.id} label=${a.ticker + (a.priceAt ? ' · atualizado em ' + shortDate(a.priceAt) : '')}>
      <${AmountInput} value=${a.price} cur=${a.cur} onInput=${v => setPrices(p => ({ ...p, [a.id]: v }))} /><//>`)}
  <//>`;
}

function AssetSheet({ close, assetId }) {
  const db = getDB();
  const a = db.assets.find(x => x.id === assetId);
  const ops = db.ops.filter(o => o.assetId === a.id).sort((x, y) => y.date.localeCompare(x.date));
  const go = (Comp, props) => { close(); openSheet(Comp, props); };
  return html`<${Sheet} title=${a.ticker + (a.name ? ' · ' + a.name : '')} close=${close} footer=${html`
      <button class="btn" onClick=${() => go(AssetForm, { asset: a })}>${Icon('edit', 16)} Editar</button><span class="grow"></span>
      <button class="btn primary" onClick=${() => go(OpForm, { asset: a })}>Comprar ou vender</button>`}>
    <h3 class="sub-h">Operações</h3>
    ${ops.length ? html`<ul class="rows">${ops.map(o => html`<li key=${o.id}><button class="row-btn" onClick=${() => go(OpForm, { asset: a, op: o })}>
      <span class="date-chip">${shortDate(o.date)}</span><span class="grow">${o.side === 'buy' ? 'Compra' : 'Venda'} de ${num(o.qty, 4)} a ${money(o.price, a.cur)}</span><${Money} v=${o.qty * o.price} cur=${a.cur} />
    </button></li>`)}</ul>` : html`<p class="muted">Nenhuma operação.</p>`}
  <//>`;
}

export function Invest() {
  const db = useDB();
  const base = db.settings.base;
  const pf = portfolio(db);
  const classes = Object.entries(pf.byClass).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const rows = pf.rows.filter(r => r.qty > 0 || r.cost > 0).sort((a, b) => toBase(db, b.market, b.asset.cur) - toBase(db, a.market, a.asset.cur));
  const closed = pf.rows.filter(r => r.qty === 0 && r.cost === 0);

  if (!db.assets.length) return html`<div class="page"><header class="page-head"><h1>Investimentos</h1></header>
    <${Empty} title="Sua carteira está vazia" text="Cadastre ações, FIIs, Tesouro, CDBs ou cripto com o preço que você pagou. Atualize os preços quando quiser ver quanto a carteira vale hoje."
      action=${html`<button class="btn primary" onClick=${() => openSheet(AssetForm)}>Adicionar ativo</button>`} /></div>`;

  return html`<div class="page">
    <header class="page-head"><h1>Investimentos</h1>
      <div class="btn-row"><button class="btn sm" onClick=${() => openSheet(PricesForm)}>Atualizar preços</button>
      <button class="btn primary sm" onClick=${() => openSheet(AssetForm)}>${Icon('plus', 16)} Ativo</button></div></header>

    <section class="stat-row three">
      <div class="stat big"><span class="stat-label">Carteira a mercado</span><span class="stat-num">${money(pf.market, base)}</span></div>
      <div class="stat"><span class="stat-label">Valor aplicado</span><span class="stat-num">${money(pf.cost, base)}</span></div>
      <div class="stat"><span class="stat-label">Resultado</span><span class=${'stat-num ' + (pf.pl >= 0 ? 'pos' : 'neg')}>${money(pf.pl, base, { sign: true })} <small>${pct(pf.plPct)}</small></span></div>
    </section>

    <div class="grid">
      <section class="panel">
        <header class="panel-head"><h2>Por classe</h2></header>
        <div class="cat-split">
          <${Donut} data=${classes.map(([k, v], i) => ({ value: v, color: rankTone(i), label: k }))}>
            <span class="donut-num">${classes.length}</span><span class="donut-cap">${classes.length === 1 ? 'classe' : 'classes'}</span>
          <//>
          <ul class="cat-list">${classes.map(([k, v], i) => html`<li key=${k}><${Dot} color=${rankTone(i)} /><span class="grow">${k}</span>
            <span class="muted small">${Math.round((v / pf.market) * 100)}%</span><${Money} v=${v} cur=${base} /></li>`)}</ul>
        </div>
      </section>
    </div>

    <section class="panel">
      <header class="panel-head"><h2>Posições</h2></header>
      <div class="table-wrap"><table class="table">
        <thead><tr><th>Ativo</th><th class="num">Qtd.</th><th class="num">Preço médio</th><th class="num">Preço atual</th><th class="num">Valor</th><th class="num">Resultado</th><th class="num">Peso</th></tr></thead>
        <tbody>${rows.map(r => html`<tr key=${r.asset.id} onClick=${() => openSheet(AssetSheet, { assetId: r.asset.id })} tabindex="0" onKeyDown=${e => e.key === 'Enter' && openSheet(AssetSheet, { assetId: r.asset.id })}>
          <td><b>${r.asset.ticker}</b><span class="muted small block">${r.asset.klass}${r.asset.name ? ' · ' + r.asset.name : ''}</span></td>
          <td class="num">${num(r.qty, 4)}</td>
          <td class="num">${money(r.avg, r.asset.cur)}</td>
          <td class="num">${money(r.asset.price, r.asset.cur)}</td>
          <td class="num"><b>${money(r.market, r.asset.cur)}</b></td>
          <td class=${'num ' + (r.pl >= 0 ? 'pos' : 'neg')}>${pct(r.plPct)}<span class="small block">${money(r.pl, r.asset.cur, { sign: true })}</span></td>
          <td class="num muted">${pf.market ? Math.round((toBase(db, r.market, r.asset.cur) / pf.market) * 100) : 0}%</td>
        </tr>`)}</tbody>
      </table></div>
      ${closed.length > 0 && html`<p class="muted small">Encerradas: ${closed.map(r => html`<button class="link" onClick=${() => openSheet(AssetSheet, { assetId: r.asset.id })}>${r.asset.ticker}</button> `)}</p>`}
    </section>
  </div>`;
}
