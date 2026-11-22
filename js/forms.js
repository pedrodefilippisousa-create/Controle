// Formulários em folha. Cada um recebe `close` do SheetHost.

import { html, useState, Sheet, Field, AmountInput, Seg, Toggle, Dot, toast, ask, openSheet, Icon, Select, tone } from './ui.js';
import { getDB, upsert, upsertMany, remove, removeWhere, PALETTE } from './store.js';
import { today, thisMonth, money, monthLabel, addMonthsKey, METHODS } from './format.js';
import { closeKeyFor, dueDateFor, position } from './calc.js';

const db = () => getDB();

function deleteWithUndo(col, item, label) {
  remove(col, item.id);
  toast(label + ' excluído', { label: 'Desfazer', run: () => upsert(col, item) });
}

function CurSelect({ value, onChange }) {
  const curs = db().settings.currencies;
  if (curs.length < 2) return null;
  return html`<${Field} label="Moeda"><${Select} value=${value} onChange=${e => onChange(e.target.value)}>${curs.map(c => html`<option value=${c}>${c}</option>`)}<//><//>`;
}

function CategoryPicker({ kind, value, onChange }) {
  const cats = db().categories.filter(c => c.kind === kind);
  return html`<div class="field"><span class="field-label">Categoria</span>
    <div class="chips" role="radiogroup" aria-label="Categoria">
      ${cats.map(c => html`<button type="button" role="radio" aria-checked=${value === c.id} class=${'chip' + (value === c.id ? ' on' : '')} onClick=${() => onChange(c.id)}><${Dot} color=${c.color} />${c.name}</button>`)}
      <button type="button" class="chip ghost" onClick=${() => openSheet(CategoryForm, { kind, onSaved: c => onChange(c.id) })}>${Icon('plus', 16)} Nova</button>
    </div></div>`;
}

const FREQS = [[1, 'Mensal'], [3, 'Trimestral'], [6, 'Semestral'], [12, 'Anual']];

const firstSrc = card => {
  const d = db();
  return card ? (d.cards[0] ? 'card:' + d.cards[0].id : '') : 'acc:' + (d.accounts[0]?.id || '');
};

// Forma de pagamento + de qual banco (ou cartão, no crédito) saiu o dinheiro.
function PayMethod({ kind, method, onChange }) {
  const options = METHODS[kind];
  return html`<div class="field"><span class="field-label">${kind === 'in' ? 'Como recebeu' : kind === 'transfer' ? 'Como transferiu' : 'Forma de pagamento'}</span>
    <div class="chips" role="radiogroup" aria-label="Forma de pagamento">
      ${options.map(([v, l]) => html`<button type="button" role="radio" aria-checked=${method === v} class=${'chip' + (method === v ? ' on' : '')} onClick=${() => onChange(v)}>${l}</button>`)}
    </div></div>`;
}

function BankSelect({ label, method, src, onChange }) {
  const d = db();
  const isCard = method === 'credito';
  const add = () => openSheet(isCard ? CardForm : AccountForm, { onSaved: x => onChange((isCard ? 'card:' : 'acc:') + x.id) });
  if (isCard && !d.cards.length) return html`<div class="field"><span class="field-label">Cartão</span><button type="button" class="btn" onClick=${add}>${Icon('plus', 16)} Cadastrar cartão</button></div>`;
  return html`<div class="field"><span class="field-label bank-label">${label || (isCard ? 'Cartão' : method === 'dinheiro' ? 'Carteira ou conta' : 'Banco')}
      <button type="button" class="link" onClick=${add}>+ ${isCard ? 'Cartão' : 'Banco'}</button></span>
    <${Select} value=${src} onChange=${e => onChange(e.target.value)}>
      ${isCard ? d.cards.map(c => html`<option value=${'card:' + c.id}>${c.name}</option>`) : d.accounts.map(a => html`<option value=${'acc:' + a.id}>${a.name}</option>`)}
    <//></div>`;
}

// Trocar a forma pode exigir trocar a lista (cartões x bancos).
const withMethod = (f, method) => {
  const toCard = method === 'credito', wasCard = (f.src || '').startsWith('card:');
  return { method, ...(toCard !== wasCard ? { src: firstSrc(toCard) } : {}) };
};

// ---------- Lançamento ----------

export function TxForm({ close, tx, preset = {} }) {
  const d = db();
  const isNew = !tx;
  const [f, setF] = useState(() => tx ? { ...tx, method: tx.method || (tx.cardId ? 'credito' : null), src: tx.cardId ? 'card:' + tx.cardId : 'acc:' + (tx.accountId || '') } : {
    type: preset.type || 'out', amount: 0, desc: '', date: today(), cur: d.settings.base, n: 1, method: preset.cardId ? 'credito' : 'pix',
    catId: null, src: preset.cardId ? 'card:' + preset.cardId : 'acc:' + (d.accounts[0]?.id || ''), toAccountId: d.accounts[1]?.id || '', note: '', fixed: false, freq: 1,
  });
  const set = patch => setF(x => ({ ...x, ...patch }));
  const [srcKind, srcId] = (f.src || 'acc:').split(':');
  const onCard = f.type === 'out' && srcKind === 'card';
  const card = onCard ? d.cards.find(c => c.id === srcId) : null;

  const save = () => {
    if (!f.amount) return toast('Digite o valor.');
    if (f.type === 'transfer' && d.accounts.length < 2) return toast('Cadastre uma segunda conta para transferir.');
    if (f.type === 'transfer' && (!f.toAccountId || srcId === f.toAccountId)) return toast('Escolha contas diferentes.');
    if (!srcId) return toast(f.method === 'credito' ? 'Cadastre o cartão primeiro.' : 'Escolha o banco.');
    const desc = f.desc.trim() || (f.type === 'transfer' ? 'Transferência' : d.categories.find(c => c.id === f.catId)?.name || (f.type === 'in' ? 'Entrada' : 'Gasto'));
    const catId = f.type === 'transfer' ? null : f.catId || d.categories.find(c => c.kind === f.type)?.id;
    if (isNew && f.fixed && f.type !== 'transfer') {
      upsert('recurring', { kind: f.type, desc, amount: f.amount, cur: f.cur, catId, freq: f.freq, day: +f.date.slice(8, 10), start: f.date.slice(0, 7), active: true, method: f.method, accountId: onCard ? null : srcId, cardId: onCard ? srcId : null });
      toast('Fixo criado. Ele entra automaticamente a cada ' + (f.freq === 1 ? 'mês' : f.freq + ' meses') + '.');
      return close();
    }
    const item = {
      id: tx?.id, type: f.type, amount: f.amount, desc, date: f.date, cur: f.cur, catId, note: f.note?.trim() || '',
      accountId: onCard ? null : srcId, cardId: onCard ? srcId : null, n: onCard ? Math.max(1, +f.n || 1) : 1,
      toAccountId: f.type === 'transfer' ? f.toAccountId : null, method: onCard ? 'credito' : f.method || null,
      importKey: tx?.importKey,
      // Compra importada mantém a fatura em que veio, salvo se mudar cartão ou data.
      ...(tx?.closeKey && onCard && tx.cardId === srcId && tx.date === f.date ? { closeKey: tx.closeKey, fromIdx: tx.fromIdx } : {}),
    };
    upsert('tx', item);
    if (onCard) {
      const ck = closeKeyFor(card, item.date);
      toast(`Na fatura de ${monthLabel(dueDateFor(card, ck).slice(0, 7))} do ${card.name}` + (item.n > 1 ? `, em ${item.n}×` : ''));
    } else toast(isNew ? 'Lançamento salvo' : 'Alterações salvas');
    close();
  };

  return html`<${Sheet} title=${isNew ? 'Novo lançamento' : 'Editar lançamento'} close=${close} footer=${html`
      ${!isNew && html`<button class="btn danger-ghost" onClick=${() => { deleteWithUndo('tx', tx, 'Lançamento'); close(); }}>Excluir</button>`}
      <span class="grow"></span>
      <button class="btn" onClick=${close}>Cancelar</button>
      <button class="btn primary" onClick=${save}>Salvar</button>`}>
    <${Seg} label="Tipo" value=${f.type} onChange=${type => set({ type, catId: null, ...(METHODS[type].some(([m]) => m === f.method) ? {} : withMethod(f, 'pix')) })} options=${[['out', 'Gasto'], ['in', 'Entrada'], ['transfer', 'Transferência']]} />
    <${AmountInput} big autofocus value=${f.amount} cur=${f.cur} onInput=${amount => set({ amount })} />
    <${Field} label="Descrição"><input value=${f.desc} placeholder=${f.type === 'in' ? 'Ex.: Freela, venda' : 'Ex.: Almoço, Uber, farmácia'} onInput=${e => set({ desc: e.target.value })} /><//>
    ${f.type !== 'transfer' && html`<${CategoryPicker} kind=${f.type} value=${f.catId} onChange=${catId => set({ catId })} />`}
    <${PayMethod} kind=${f.type} method=${f.method} onChange=${m => set(withMethod(f, m))} />
    <div class="row2">
      <${BankSelect} label=${f.type === 'transfer' ? 'Do banco' : f.type === 'in' && f.method !== 'dinheiro' ? 'Recebido no banco' : null} method=${f.method} src=${f.src} onChange=${src => set({ src })} />
      ${f.type === 'transfer'
        ? html`<${Field} label="Para o banco"><${Select} value=${f.toAccountId} onChange=${e => set({ toAccountId: e.target.value })}>${d.accounts.map(a => html`<option value=${a.id}>${a.name}</option>`)}<//><//>`
        : html`<${Field} label="Data"><input type="date" value=${f.date} onInput=${e => set({ date: e.target.value })} /><//>`}
    </div>
    ${f.type === 'transfer' && html`<${Field} label="Data"><input type="date" value=${f.date} onInput=${e => set({ date: e.target.value })} /><//>`}
    ${onCard && !f.fixed && html`<div class="row2">
      <${Field} label="Parcelas"><input type="number" min="1" max="48" value=${f.n} onInput=${e => set({ n: e.target.value })} /><//>
      <div class="field calc-note">${f.amount > 0 && +f.n > 1 ? html`<span><b>${f.n}×</b> de ${money(f.amount / f.n, f.cur)}</span>` : html`<span class="muted">À vista</span>`}</div>
    </div>`}
    <${CurSelect} value=${f.cur} onChange=${cur => set({ cur })} />
    ${isNew && f.type !== 'transfer' && html`<div class="fixed-box">
      <${Toggle} checked=${f.fixed} onChange=${fixed => set({ fixed })} label="Repete (salário, aluguel, assinatura)" />
      ${f.fixed && html`<${Field} label="A cada"><${Select} value=${f.freq} onChange=${e => set({ freq: +e.target.value })}>${FREQS.map(([v, l]) => html`<option value=${v}>${l}</option>`)}<//><//>`}
    </div>`}
    ${!f.fixed && html`<${Field} label="Observação"><textarea rows="2" value=${f.note} onInput=${e => set({ note: e.target.value })} placeholder="Opcional"></textarea><//>`}
  <//>`;
}

// ---------- Fixos (recorrentes) ----------

export function RecurringForm({ close, rec, preset = {} }) {
  const d = db();
  const isNew = !rec;
  const [f, setF] = useState(() => rec ? { ...rec, method: rec.method || (rec.cardId ? 'credito' : null), src: rec.cardId ? 'card:' + rec.cardId : 'acc:' + (rec.accountId || '') } : {
    kind: preset.kind || 'out', desc: '', amount: 0, cur: d.settings.base, catId: null, freq: 1, day: +today().slice(8, 10),
    start: thisMonth(), end: '', active: true, sub: !!preset.sub, method: 'pix', src: 'acc:' + (d.accounts[0]?.id || ''),
  });
  const set = patch => setF(x => ({ ...x, ...patch }));
  const [srcKind, srcId] = f.src.split(':');

  const save = () => {
    if (!f.desc.trim()) return toast('Dê um nome.');
    if (!f.amount) return toast('Digite o valor.');
    const onCard = f.kind === 'out' && srcKind === 'card';
    upsert('recurring', {
      id: rec?.id, kind: f.kind, desc: f.desc.trim(), amount: f.amount, cur: f.cur, freq: +f.freq, day: Math.min(31, Math.max(1, +f.day || 1)),
      start: f.start, end: f.end || null, active: f.active, sub: f.kind === 'out' && f.sub, skip: rec?.skip || [],
      catId: f.catId || d.categories.find(c => c.kind === f.kind && (f.sub ? c.name === 'Assinaturas' : true))?.id,
      accountId: onCard ? null : srcId, cardId: onCard ? srcId : null, method: onCard ? 'credito' : f.method || null,
    });
    toast(isNew ? 'Fixo criado' : 'Alterações salvas');
    close();
  };

  const yearly = f.amount * (12 / (+f.freq || 1));
  return html`<${Sheet} title=${isNew ? (f.sub ? 'Nova assinatura' : 'Novo fixo') : 'Editar fixo'} close=${close} footer=${html`
      ${!isNew && html`<button class="btn danger-ghost" onClick=${() => { deleteWithUndo('recurring', rec, 'Fixo'); close(); }}>Excluir</button>`}
      <span class="grow"></span>
      <button class="btn" onClick=${close}>Cancelar</button>
      <button class="btn primary" onClick=${save}>Salvar</button>`}>
    <${Seg} label="Tipo" value=${f.kind} onChange=${kind => set({ kind, catId: null, ...(METHODS[kind].some(([m]) => m === f.method) ? {} : withMethod(f, 'pix')) })} options=${[['out', 'Saída fixa'], ['in', 'Renda fixa']]} />
    <${AmountInput} big value=${f.amount} cur=${f.cur} onInput=${amount => set({ amount })} />
    <${Field} label="Nome"><input value=${f.desc} placeholder=${f.kind === 'in' ? 'Ex.: Mesada, Salário, Estágio' : 'Ex.: Aluguel, Netflix, Academia'} onInput=${e => set({ desc: e.target.value })} /><//>
    <${CategoryPicker} kind=${f.kind} value=${f.catId} onChange=${catId => set({ catId })} />
    <div class="row3">
      <${Field} label="Frequência"><${Select} value=${f.freq} onChange=${e => set({ freq: +e.target.value })}>${FREQS.map(([v, l]) => html`<option value=${v}>${l}</option>`)}<//><//>
      <${Field} label="Dia"><input type="number" min="1" max="31" value=${f.day} onInput=${e => set({ day: e.target.value })} /><//>
      <${Field} label="Desde"><input type="month" value=${f.start} onInput=${e => set({ start: e.target.value })} /><//>
    </div>
    <${PayMethod} kind=${f.kind} method=${f.method} onChange=${m => set(withMethod(f, m))} />
    <div class="row2">
      <${BankSelect} label=${f.kind === 'in' && f.method !== 'dinheiro' ? 'Cai no banco' : null} method=${f.method} src=${f.src} onChange=${src => set({ src })} />
      <${Field} label="Até" hint="Vazio = sem fim"><input type="month" value=${f.end || ''} onInput=${e => set({ end: e.target.value })} /><//>
    </div>
    <${CurSelect} value=${f.cur} onChange=${cur => set({ cur })} />
    ${f.kind === 'out' && html`<${Toggle} checked=${f.sub} onChange=${sub => set({ sub })} label="É uma assinatura" />`}
    <${Toggle} checked=${f.active} onChange=${active => set({ active })} label="Ativo" />
    ${f.amount > 0 && +f.freq !== 12 && html`<p class="muted small">Isso dá ${money(yearly, f.cur)} por ano.</p>`}
  <//>`;
}

// ---------- Contas ----------

const BANK_NAMES = ['Nubank', 'Itaú', 'Bradesco', 'Banco do Brasil', 'Caixa', 'Santander', 'Inter', 'XP', 'Mercado Pago', 'C6', 'PicPay', 'Sicredi'];

export function AccountForm({ close, acc, onSaved }) {
  const d = db();
  const [f, setF] = useState(acc || { name: '', type: 'corrente', cur: d.settings.base, initial: 0 });
  const set = patch => setF(x => ({ ...x, ...patch }));
  const used = acc && (d.tx.some(t => t.accountId === acc.id || t.toAccountId === acc.id) || d.recurring.some(r => r.accountId === acc.id));
  const del = async () => {
    if (d.accounts.length === 1) return toast('Você precisa de pelo menos uma conta.');
    if (used && !(await ask('Excluir esta conta?', { detail: 'Lançamentos ligados a ela continuam no histórico, mas deixam de somar em saldo de conta.', ok: 'Excluir conta', danger: true }))) return;
    const other = d.accounts.find(a => a.id !== acc.id);
    const paid = d.cards.filter(c => c.payAccountId === acc.id);
    if (paid.length) upsertMany('cards', paid.map(c => ({ ...c, payAccountId: other.id })));
    deleteWithUndo('accounts', acc, 'Conta'); close();
  };
  return html`<${Sheet} title=${acc ? 'Editar conta' : 'Nova conta'} close=${close} footer=${html`
      ${acc && html`<button class="btn danger-ghost" onClick=${del}>Excluir</button>`}
      <span class="grow"></span>
      <button class="btn" onClick=${close}>Cancelar</button>
      <button class="btn primary" onClick=${() => { if (!f.name.trim()) return toast('Dê um nome.'); const saved = upsert('accounts', { ...f, name: f.name.trim() }); onSaved?.(saved); close(); }}>Salvar</button>`}>
    <${Field} label="Nome do banco"><input value=${f.name} placeholder="Ex.: Nubank, Itaú, Carteira" onInput=${e => set({ name: e.target.value })} /><//>
    ${!acc && html`<div class="chips">${BANK_NAMES.filter(n => !d.accounts.some(a => a.name === n)).map(n => html`<button type="button" class=${'chip' + (f.name === n ? ' on' : '')} onClick=${() => set({ name: n })}>${n}</button>`)}</div>`}
    <${Field} label="Tipo"><${Select} value=${f.type} onChange=${e => set({ type: e.target.value })}>
      <option value="corrente">Conta corrente</option><option value="poupanca">Poupança / reserva</option><option value="dinheiro">Dinheiro vivo</option><option value="corretora">Saldo em corretora</option><option value="outro">Outra</option>
    <//><//>
    <${Field} label="Saldo inicial" hint="Quanto havia na conta antes do primeiro lançamento no app."><${AmountInput} value=${f.initial} cur=${f.cur} onInput=${initial => set({ initial })} /><//>
    <${CurSelect} value=${f.cur} onChange=${cur => set({ cur })} />
  <//>`;
}

// ---------- Cartões ----------

const CARD_NAMES = ['XP', 'Mercado Pago', 'Nubank', 'Inter', 'Itaú', 'C6', 'Santander', 'Bradesco'];

export function CardForm({ close, card, onSaved }) {
  const d = db();
  const [f, setF] = useState(card || { name: '', limit: 0, closeDay: 25, dueDay: 5, cur: d.settings.base, payAccountId: d.accounts[0]?.id, color: PALETTE[(d.cards.length + 1) % PALETTE.length] });
  const set = patch => setF(x => ({ ...x, ...patch }));
  const del = async () => {
    const n = d.tx.filter(t => t.cardId === card.id).length;
    const recs = d.recurring.filter(r => r.cardId === card.id);
    const detail = [n && (n === 1 ? 'A compra lançada nele também será excluída.' : `As ${n} compras lançadas nele também serão excluídas.`), recs.length && `${recs.length === 1 ? 'O fixo cobrado nele passa' : `Os ${recs.length} fixos cobrados nele passam`} a sair da conta ${d.accounts.find(a => a.id === card.payAccountId)?.name || d.accounts[0]?.name}.`].filter(Boolean).join(' ');
    if (detail && !(await ask('Excluir este cartão?', { detail, ok: 'Excluir cartão', danger: true }))) return;
    if (recs.length) upsertMany('recurring', recs.map(r => ({ ...r, cardId: null, accountId: card.payAccountId || d.accounts[0]?.id })));
    removeWhere('tx', t => t.cardId === card.id);
    remove('cards', card.id);
    toast('Cartão excluído'); close();
  };
  return html`<${Sheet} title=${card ? 'Editar cartão' : 'Novo cartão'} close=${close} footer=${html`
      ${card && html`<button class="btn danger-ghost" onClick=${del}>Excluir</button>`}
      <span class="grow"></span>
      <button class="btn" onClick=${close}>Cancelar</button>
      <button class="btn primary" onClick=${() => { if (!f.name.trim()) return toast('Dê um nome.'); const saved = upsert('cards', { ...f, name: f.name.trim(), closeDay: +f.closeDay, dueDay: +f.dueDay }); onSaved?.(saved); close(); }}>Salvar</button>`}>
    <${Field} label="Nome"><input value=${f.name} placeholder="Ex.: XP, Mercado Pago" onInput=${e => set({ name: e.target.value })} /><//>
    ${!card && html`<div class="chips">${CARD_NAMES.filter(n => !d.cards.some(c => c.name === n)).map(n => html`<button type="button" class=${'chip' + (f.name === n ? ' on' : '')} onClick=${() => set({ name: n })}>${n}</button>`)}</div>`}
    <${Field} label="Limite"><${AmountInput} value=${f.limit} cur=${f.cur} onInput=${limit => set({ limit })} /><//>
    <div class="row2">
      <${Field} label="Fecha no dia" hint="Na tela da fatura, no app do banco."><input type="number" min="1" max="31" value=${f.closeDay} onInput=${e => set({ closeDay: e.target.value })} /><//>
      <${Field} label="Vence no dia"><input type="number" min="1" max="31" value=${f.dueDay} onInput=${e => set({ dueDay: e.target.value })} /><//>
    </div>
    <${Field} label="Fatura paga pela conta" hint="No vencimento, o valor da fatura sai desta conta."><${Select} value=${f.payAccountId} onChange=${e => set({ payAccountId: e.target.value })}>${d.accounts.map(a => html`<option value=${a.id}>${a.name}</option>`)}<//><//>
  <//>`;
}

// ---------- Categorias ----------

export function CategoryForm({ close, cat, kind = 'out', onSaved }) {
  const d = db();
  const [f, setF] = useState(cat || { name: '', kind, color: PALETTE[d.categories.length % PALETTE.length] });
  const set = patch => setF(x => ({ ...x, ...patch }));
  const save = () => {
    if (!f.name.trim()) return toast('Dê um nome.');
    const saved = upsert('categories', { ...f, name: f.name.trim() });
    onSaved?.(saved); close();
  };
  return html`<${Sheet} title=${cat ? 'Editar categoria' : 'Nova categoria'} close=${close} footer=${html`
      ${cat && html`<button class="btn danger-ghost" onClick=${() => { deleteWithUndo('categories', cat, 'Categoria'); close(); }}>Excluir</button>`}
      <span class="grow"></span>
      <button class="btn" onClick=${close}>Cancelar</button>
      <button class="btn primary" onClick=${save}>Salvar</button>`}>
    <${Field} label="Nome"><input value=${f.name} onInput=${e => set({ name: e.target.value })} /><//>
    ${!cat && html`<${Seg} label="Tipo" value=${f.kind} onChange=${k => set({ kind: k })} options=${[['out', 'Gasto'], ['in', 'Entrada']]} />`}
    <div class="field"><span class="field-label">Cor</span><div class="swatches">${PALETTE.slice(0, 6).map(c => html`<button type="button" class=${'swatch' + (f.color === c ? ' on' : '')} style=${{ background: tone(c) }} aria-label=${'Cor ' + c} onClick=${() => set({ color: c })}></button>`)}</div></div>
  <//>`;
}

// ---------- Orçamento ----------

export function BudgetForm({ close, budget }) {
  const d = db();
  const taken = new Set(d.budgets.map(b => b.catId));
  const free = d.categories.filter(c => c.kind === 'out' && (!taken.has(c.id) || c.id === budget?.catId));
  const [f, setF] = useState(budget || { catId: free[0]?.id, limit: 0 });
  const set = patch => setF(x => ({ ...x, ...patch }));
  return html`<${Sheet} title=${budget ? 'Editar limite' : 'Novo limite de gasto'} close=${close} footer=${html`
      ${budget && html`<button class="btn danger-ghost" onClick=${() => { deleteWithUndo('budgets', budget, 'Limite'); close(); }}>Excluir</button>`}
      <span class="grow"></span>
      <button class="btn" onClick=${close}>Cancelar</button>
      <button class="btn primary" onClick=${() => { if (!f.limit) return toast('Digite o limite.'); upsert('budgets', f); close(); }}>Salvar</button>`}>
    <${Field} label="Categoria"><${Select} value=${f.catId} disabled=${!!budget} onChange=${e => set({ catId: e.target.value })}>${free.map(c => html`<option value=${c.id}>${c.name}</option>`)}<//><//>
    <${Field} label="Limite por mês"><${AmountInput} big value=${f.limit} cur=${d.settings.base} onInput=${limit => set({ limit })} /><//>
  <//>`;
}

// ---------- Metas ----------

export function GoalForm({ close, goal }) {
  const [f, setF] = useState(goal || { name: '', target: 0, saved: 0, deadline: addMonthsKey(thisMonth(), 12), color: PALETTE[2] });
  const set = patch => setF(x => ({ ...x, ...patch }));
  const base = db().settings.base;
  return html`<${Sheet} title=${goal ? 'Editar meta' : 'Nova meta'} close=${close} footer=${html`
      ${goal && html`<button class="btn danger-ghost" onClick=${() => { deleteWithUndo('goals', goal, 'Meta'); close(); }}>Excluir</button>`}
      <span class="grow"></span>
      <button class="btn" onClick=${close}>Cancelar</button>
      <button class="btn primary" onClick=${() => { if (!f.name.trim() || !f.target) return toast('Preencha nome e valor da meta.'); upsert('goals', { ...f, name: f.name.trim() }); close(); }}>Salvar</button>`}>
    <${Field} label="Para quê"><input value=${f.name} placeholder="Ex.: Reserva de emergência, intercâmbio, carro" onInput=${e => set({ name: e.target.value })} /><//>
    <div class="row2">
      <${Field} label="Valor da meta"><${AmountInput} value=${f.target} cur=${base} onInput=${target => set({ target })} /><//>
      <${Field} label="Já guardado"><${AmountInput} value=${f.saved} cur=${base} onInput=${saved => set({ saved })} /><//>
    </div>
    <${Field} label="Até quando"><input type="month" value=${f.deadline} onInput=${e => set({ deadline: e.target.value })} /><//>
    <div class="field"><span class="field-label">Cor</span><div class="swatches">${PALETTE.slice(0, 6).map(c => html`<button type="button" class=${'swatch' + (f.color === c ? ' on' : '')} style=${{ background: tone(c) }} aria-label=${'Cor ' + c} onClick=${() => set({ color: c })}></button>`)}</div></div>
  <//>`;
}

export function GoalDepositForm({ close, goal }) {
  const [v, setV] = useState(0);
  const [side, setSide] = useState('in');
  return html`<${Sheet} title=${goal.name} close=${close} footer=${html`
      <button class="btn" onClick=${close}>Cancelar</button>
      <button class="btn primary" onClick=${() => { if (!v) return; upsert('goals', { ...goal, saved: Math.max(0, (goal.saved || 0) + (side === 'in' ? v : -v)) }); toast(side === 'in' ? 'Valor guardado' : 'Valor retirado'); close(); }}>${side === 'in' ? 'Guardar' : 'Retirar'}</button>`}>
    <${Seg} label="Operação" value=${side} onChange=${setSide} options=${[['in', 'Guardar'], ['out', 'Retirar']]} />
    <${AmountInput} big autofocus value=${v} cur=${db().settings.base} onInput=${setV} />
  <//>`;
}

// ---------- Investimentos ----------

const KLASSES = ['Ação', 'FII', 'Renda fixa', 'Tesouro', 'ETF', 'Stock', 'REIT', 'Cripto', 'Fundo', 'Outro'];

export function AssetForm({ close, asset }) {
  const d = db();
  const isNew = !asset;
  const [f, setF] = useState(asset || { ticker: '', name: '', klass: 'Ação', cur: d.settings.base, price: 0, qty: 0, avg: 0, date: today(), accountId: '' });
  const set = patch => setF(x => ({ ...x, ...patch }));
  const save = () => {
    if (!f.ticker.trim()) return toast('Digite o código ou nome do ativo.');
    const { qty, avg, date, accountId, ...rest } = f;
    const a = upsert('assets', { ...rest, ticker: f.ticker.trim().toUpperCase(), price: f.price || avg, priceAt: today() });
    if (isNew && qty > 0) upsert('ops', { assetId: a.id, side: 'buy', qty: +qty, price: avg, date, accountId: accountId || null });
    toast(isNew ? 'Ativo adicionado' : 'Alterações salvas'); close();
  };
  const del = async () => {
    if (!(await ask('Excluir ' + asset.ticker + '?', { detail: 'As operações deste ativo também serão excluídas.', ok: 'Excluir ativo', danger: true }))) return;
    removeWhere('ops', o => o.assetId === asset.id);
    removeWhere('dividends', o => o.assetId === asset.id);
    remove('assets', asset.id); toast('Ativo excluído'); close();
  };
  return html`<${Sheet} title=${isNew ? 'Novo ativo' : asset.ticker} close=${close} footer=${html`
      ${!isNew && html`<button class="btn danger-ghost" onClick=${del}>Excluir</button>`}
      <span class="grow"></span>
      <button class="btn" onClick=${close}>Cancelar</button>
      <button class="btn primary" onClick=${save}>Salvar</button>`}>
    <div class="row2">
      <${Field} label="Código"><input value=${f.ticker} placeholder="ITSA4, MXRF11, CDB Inter" onInput=${e => set({ ticker: e.target.value })} /><//>
      <${Field} label="Classe"><${Select} value=${f.klass} onChange=${e => set({ klass: e.target.value })}>${KLASSES.map(k => html`<option value=${k}>${k}</option>`)}<//><//>
    </div>
    <${Field} label="Nome" hint="Opcional"><input value=${f.name} onInput=${e => set({ name: e.target.value })} /><//>
    ${isNew && html`<div class="row3">
      <${Field} label="Quantidade"><input inputmode="decimal" value=${f.qty || ''} onInput=${e => set({ qty: +e.target.value.replace(',', '.') || 0 })} /><//>
      <${Field} label="Preço pago"><${AmountInput} value=${f.avg} cur=${f.cur} onInput=${avg => set({ avg })} /><//>
      <${Field} label="Data"><input type="date" value=${f.date} onInput=${e => set({ date: e.target.value })} /><//>
    </div>
    <${Field} label="Dinheiro saiu de" hint="Opcional. Desconta o valor do saldo da conta."><${Select} value=${f.accountId} onChange=${e => set({ accountId: e.target.value })}><option value="">Não descontar</option>${d.accounts.map(a => html`<option value=${a.id}>${a.name}</option>`)}<//><//>`}
    <${Field} label="Preço atual" hint="Atualize quando quiser ver o resultado a mercado."><${AmountInput} value=${f.price} cur=${f.cur} onInput=${price => set({ price })} /><//>
    <${CurSelect} value=${f.cur} onChange=${cur => set({ cur })} />
  <//>`;
}

export function OpForm({ close, asset, op }) {
  const d = db();
  const pos = position(d, asset);
  const [f, setF] = useState(op || { side: 'buy', qty: 0, price: asset.price || 0, date: today(), accountId: '' });
  const set = patch => setF(x => ({ ...x, ...patch }));
  const save = () => {
    if (!f.qty || !f.price) return toast('Preencha quantidade e preço.');
    if (f.side === 'sell' && f.qty > pos.qty + (op?.side === 'sell' ? op.qty : 0)) return toast(`Você tem ${pos.qty} para vender.`);
    upsert('ops', { ...f, assetId: asset.id, qty: +f.qty, accountId: f.accountId || null });
    toast(f.side === 'buy' ? 'Compra registrada' : 'Venda registrada'); close();
  };
  return html`<${Sheet} title=${(op ? 'Editar operação · ' : '') + asset.ticker} close=${close} footer=${html`
      ${op && html`<button class="btn danger-ghost" onClick=${() => { deleteWithUndo('ops', op, 'Operação'); close(); }}>Excluir</button>`}
      <span class="grow"></span>
      <button class="btn" onClick=${close}>Cancelar</button>
      <button class="btn primary" onClick=${save}>Salvar</button>`}>
    <${Seg} label="Operação" value=${f.side} onChange=${side => set({ side })} options=${[['buy', 'Compra'], ['sell', 'Venda']]} />
    <div class="row3">
      <${Field} label="Quantidade"><input inputmode="decimal" value=${f.qty || ''} onInput=${e => set({ qty: +e.target.value.replace(',', '.') || 0 })} /><//>
      <${Field} label="Preço"><${AmountInput} value=${f.price} cur=${asset.cur} onInput=${price => set({ price })} /><//>
      <${Field} label="Data"><input type="date" value=${f.date} onInput=${e => set({ date: e.target.value })} /><//>
    </div>
    <${Field} label=${f.side === 'buy' ? 'Dinheiro saiu de' : 'Dinheiro entrou em'}><${Select} value=${f.accountId || ''} onChange=${e => set({ accountId: e.target.value })}><option value="">Não mexer em conta</option>${d.accounts.map(a => html`<option value=${a.id}>${a.name}</option>`)}<//><//>
    ${f.qty > 0 && f.price > 0 && html`<p class="muted small">Total: ${money(f.qty * f.price, asset.cur)}</p>`}
  <//>`;
}

// Pular um mês de um fixo (ex.: não recebeu a mesada em julho)
export async function skipOccurrence(rec, key) {
  const ok = await ask(`Pular "${rec.desc}" em ${monthLabel(key)}?`, { detail: 'Só este mês deixa de contar. Os outros continuam iguais.', ok: 'Pular este mês' });
  if (!ok) return;
  upsert('recurring', { ...rec, skip: [...(rec.skip || []), key] });
  toast('Mês pulado', { label: 'Desfazer', run: () => upsert('recurring', { ...rec }) });
}

