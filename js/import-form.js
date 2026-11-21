// Folha de importação: escolhe o destino (conta ou cartão), lê o arquivo,
// mostra a prévia com categoria sugerida e grava só o que estiver marcado.

import { html, useState, Sheet, Field, Select, Toggle, toast, Icon } from './ui.js';
import { getDB, upsertMany } from './store.js';
import { money, monthLabel, shortDate, addMonthsKey } from './format.js';
import { dueDateFor } from './calc.js';
import { decode, parseFile, rowsFrom, spendSign, guessInvoice, buildPreview, toTransactions } from './importer.js';

export function ImportForm({ close, cardId, invKey: presetInv }) {
  const d = getDB();
  const [dest, setDest] = useState(cardId ? 'card:' + cardId : d.cards[0] ? 'card:' + d.cards[0].id : 'acc:' + d.accounts[0].id);
  const [file, setFile] = useState(null);   // { name, parsed }
  const [map, setMap] = useState(null);     // remapeamento manual de colunas (CSV)
  const [invert, setInvert] = useState(false);
  const [invKey, setInvKey] = useState(presetInv || null);
  const [edits, setEdits] = useState({});   // i -> { on, catId }
  const [error, setError] = useState('');

  const [kind, id] = dest.split(':');
  const target = kind === 'card' ? d.cards.find(c => c.id === id) : d.accounts.find(a => a.id === id);
  const toCard = kind === 'card';

  const parsed = file && (map && file.parsed.table ? { ...file.parsed, map, rows: rowsFrom(file.parsed.table, map, file.parsed.start) } : file?.parsed);
  const baseSign = parsed ? spendSign(parsed, toCard) : 1;
  const sign = invert ? -baseSign : baseSign;
  const inv = toCard && parsed ? invKey || guessInvoice(target, parsed.rows) : null;
  const preview = parsed ? buildPreview(d, parsed, { dest: { kind, id }, sign, invKey: inv }).map(r => ({ ...r, ...edits[r.i] })) : [];
  const chosen = preview.filter(r => r.on);
  // Fatura: total de compras. Extrato: resultado (entradas − saídas), com sinal.
  const total = chosen.reduce((s, r) => s + (r.kind === 'in' ? 1 : -1) * r.amount, 0) * (toCard ? -1 : 1);
  const cats = kindOf => d.categories.filter(c => c.kind === kindOf);

  const pick = async e => {
    const f = e.target.files?.[0];
    if (!f) return;
    setError(''); setMap(null); setEdits({}); setInvert(false); setInvKey(presetInv || null);
    try {
      const p = parseFile(decode(await f.arrayBuffer()), f.name);
      if (!p.rows.length && !p.table?.length) return setError('Não encontrei lançamentos neste arquivo. Ele precisa ser CSV ou OFX.');
      setFile({ name: f.name, parsed: p });
    } catch (err) { console.warn(err); setError('Não consegui ler este arquivo.'); }
  };

  const edit = (row, patch) => setEdits(x => {
    const next = { ...x, [row.i]: { ...x[row.i], ...patch } };
    // Trocar a categoria vale para o mesmo estabelecimento nas outras linhas.
    if (patch.catId) preview.forEach(r => { if (r.i !== row.i && r.mkey === row.mkey && r.kind === row.kind) next[r.i] = { ...next[r.i], catId: patch.catId }; });
    return next;
  });
  const all = on => setEdits(x => Object.fromEntries(preview.map(r => [r.i, { ...x[r.i], on: on && !r.dup }])));

  const save = () => {
    if (!chosen.length) return toast('Nada marcado para importar.');
    upsertMany('tx', toTransactions(chosen, { kind, id }, target.cur || d.settings.base));
    toast(`${chosen.length} ${chosen.length === 1 ? 'lançamento importado' : 'lançamentos importados'}`);
    close();
    if (toCard) location.hash = `#/carteira?card=${id}&inv=${inv}`;
  };

  const invOptions = toCard && inv ? Array.from({ length: 8 }, (_, i) => addMonthsKey(inv, i - 4)) : [];
  const dups = preview.filter(r => r.dup).length;
  const skipped = preview.filter(r => !r.dup && !r.on).length;

  return html`<${Sheet} wide title="Importar extrato ou fatura" close=${close} footer=${html`
      ${file && html`<span class="muted small">${chosen.length} de ${preview.length} · ${money(total, d.settings.base, { sign: !toCard })}</span>`}
      <span class="grow"></span>
      <button class="btn" onClick=${close}>Cancelar</button>
      <button class="btn primary" disabled=${!chosen.length} onClick=${save}>Importar ${chosen.length || ''}</button>`}>
    <div class="row2">
      <${Field} label="Importar para">
        <${Select} value=${dest} onChange=${e => { setDest(e.target.value); setEdits({}); setInvKey(null); setInvert(false); }}>
          ${d.cards.length > 0 && html`<optgroup label="Fatura de cartão">${d.cards.map(c => html`<option value=${'card:' + c.id}>${c.name}</option>`)}</optgroup>`}
          <optgroup label="Extrato de conta">${d.accounts.map(a => html`<option value=${'acc:' + a.id}>${a.name}</option>`)}</optgroup>
        <//>
      <//>
      <label class="field"><span class="field-label">Arquivo</span>
        <span class="file-pick btn">${Icon('plus', 16)} ${file ? file.name : 'Escolher CSV ou OFX'}<input type="file" accept=".csv,.ofx,.qfx,.txt,text/csv" onChange=${pick} hidden /></span>
      </label>
    </div>

    ${!file && html`<p class="muted small">No app ou site do banco, exporte a fatura do cartão ou o extrato da conta em <b>CSV</b> ou <b>OFX</b> e escolha o arquivo aqui. Nada é enviado para fora do aparelho. Lançamentos que já foram importados antes são reconhecidos e não duplicam, então pode importar o mês inteiro de novo sem medo.</p>`}
    ${error && html`<p class="callout warn">${error}</p>`}

    ${file && parsed.kind === 'csv' && html`<details class="imp-map" open=${!parsed.rows.length}>
      <summary class="muted small">Colunas do arquivo${parsed.rows.length ? '' : ': não reconheci sozinho, indique quais são'}</summary>
      <div class="row3">${[['date', 'Data'], ['desc', 'Descrição'], ['amount', 'Valor']].map(([k, l]) => html`<${Field} key=${k} label=${l}>
        <${Select} value=${String(parsed.map?.[k] ?? -1)} onChange=${e => { setEdits({}); setMap({ date: -1, desc: -1, amount: -1, parcel: -1, ...(parsed.map || {}), [k]: +e.target.value }); }}>
          <option value="-1">—</option>${parsed.headers.map((h, i) => html`<option value=${String(i)}>${h || 'Coluna ' + (i + 1)}</option>`)}
        <//><//>`)}</div>
    </details>`}

    ${file && preview.length > 0 && html`
      <div class="imp-opts">
        ${toCard && html`<${Field} label="Fatura">
          <${Select} value=${inv} onChange=${e => { setInvKey(e.target.value); setEdits({}); }}>
            ${invOptions.map(k => html`<option value=${k}>Vence em ${monthLabel(dueDateFor(target, k).slice(0, 7))}</option>`)}
          <//><//>`}
        <${Toggle} checked=${invert} onChange=${v => { setInvert(v); setEdits({}); }} label=${toCard ? 'Inverter sinais (compras vieram negativas/positivas trocadas)' : 'Inverter sinais (gastos vieram positivos)'} />
      </div>
      <div class="imp-head">
        <span class="muted small">${[dups && `${dups} já importado${dups > 1 ? 's' : ''}`, skipped && `${skipped} desmarcado${skipped > 1 ? 's' : ''}`].filter(Boolean).join(' · ') || 'Confira as categorias antes de importar.'}</span>
        <span class="imp-all"><button class="link" onClick=${() => all(true)}>Marcar todos</button><button class="link" onClick=${() => all(false)}>Desmarcar</button></span>
      </div>
      <ul class="imp-list">${preview.map(r => html`<li key=${r.i} class=${'imp-row' + (r.on ? '' : ' off')}>
        <input type="checkbox" checked=${r.on} disabled=${r.dup} onChange=${e => edit(r, { on: e.target.checked })} aria-label=${'Importar ' + r.desc} />
        <span class="imp-date">${shortDate(r.date)}</span>
        <span class="imp-desc"><span class="tx-desc">${r.desc}</span>
          <span class="tx-meta">${[r.parcel && `parcela ${r.parcel.k} de ${r.parcel.n}`, r.dup ? 'já importado' : r.note].filter(Boolean).join(' · ')}</span></span>
        <select class="imp-cat" value=${r.catId} disabled=${r.dup} onChange=${e => edit(r, { catId: e.target.value, on: true })} aria-label="Categoria">
          ${cats(r.kind).map(c => html`<option value=${c.id} selected=${c.id === r.catId}>${c.name}</option>`)}
        </select>
        <span class=${'imp-amt money' + (r.kind === 'in' || r.amount < 0 ? ' pos' : '')}>${r.kind === 'in' ? '+' : ''}${money(r.amount, target.cur || d.settings.base)}</span>
      </li>`)}</ul>`}
  <//>`;
}
