import { html, useState, useEffect, useDB, Field, Seg, Dot, AmountInput, openSheet, toast, ask, Icon, Select } from '../ui.js';
import { setSettings, exportBackup, importBackup, replaceAll, merge, getDB, blankDB } from '../store.js';
import { getConfig, saveConfig, init as initSync, signIn, signUp, signOut, getUser, getStatus, onStatus, pull } from '../sync.js';
import { CategoryForm } from '../forms.js';

const SYNC_TEXT = {
  off: 'Desligada. Os dados ficam só neste aparelho.',
  signedout: 'Configurada. Entre com sua conta para sincronizar.',
  idle: 'Sincronizado',
  syncing: 'Sincronizando…',
  offline: 'Sem internet. As mudanças serão enviadas quando a conexão voltar.',
  error: 'Erro ao sincronizar',
};

function SyncPanel() {
  const [st, setSt] = useState(getStatus());
  const [cfg, setCfg] = useState(getConfig() || { url: '', key: '' });
  const [email, setEmail] = useState('');
  const [pass, setPass] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(!getConfig());
  useEffect(() => onStatus(setSt), []);
  const user = getUser();

  const run = async fn => { setBusy(true); try { await fn(); } catch (e) { toast(e.message); } finally { setBusy(false); } };

  return html`<section class="panel">
    <header class="panel-head"><h2>Sincronização</h2><span class=${'sync-pill s-' + st.state}>${st.state === 'idle' ? 'Ativa' : st.state === 'off' ? 'Desligada' : st.state === 'error' ? 'Erro' : ''}</span></header>
    <p class="muted">${SYNC_TEXT[st.state]}${st.state === 'idle' && st.at ? ` às ${st.at.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : ''}${st.error ? ': ' + st.error : ''}</p>

    ${editing ? html`<div class="stack">
      <p class="small">Cole o endereço e a chave pública (anon) do seu projeto no Supabase. O passo a passo está no README do projeto.</p>
      <${Field} label="URL do projeto"><input value=${cfg.url} placeholder="https://xxxx.supabase.co" onInput=${e => setCfg({ ...cfg, url: e.target.value.trim() })} /><//>
      <${Field} label="Chave anon"><input value=${cfg.key} placeholder="eyJhbGciOi…" onInput=${e => setCfg({ ...cfg, key: e.target.value.trim() })} /><//>
      <div class="btn-row"><button class="btn primary" disabled=${busy || !cfg.url || !cfg.key} onClick=${() => run(async () => { saveConfig(cfg); await initSync(); setEditing(false); toast('Configuração salva'); })}>Salvar configuração</button>
      ${getConfig() && html`<button class="btn" onClick=${() => setEditing(false)}>Cancelar</button>`}</div>
    </div>` : user ? html`<div class="stack">
      <p>Conectado como <b>${user.email}</b></p>
      <div class="btn-row">
        <button class="btn" disabled=${busy} onClick=${() => run(pull)}>Sincronizar agora</button>
        <button class="btn" disabled=${busy} onClick=${() => run(signOut)}>Sair</button>
      </div>
    </div>` : html`<form class="stack" onSubmit=${e => { e.preventDefault(); run(async () => { await signIn(email, pass); toast('Conectado'); }); }}>
      <${Field} label="E-mail"><input type="email" autocomplete="email" value=${email} onInput=${e => setEmail(e.target.value)} required /><//>
      <${Field} label="Senha"><input type="password" autocomplete="current-password" minlength="6" value=${pass} onInput=${e => setPass(e.target.value)} required /><//>
      <div class="btn-row">
        <button class="btn primary" type="submit" disabled=${busy}>Entrar</button>
        <button class="btn" type="button" disabled=${busy || !email || pass.length < 6} onClick=${() => run(async () => {
          const r = await signUp(email, pass);
          toast(r === 'confirm' ? 'Conta criada. Confirme pelo link no seu e-mail e depois entre aqui.' : 'Conta criada e conectada');
        })}>Criar conta</button>
      </div>
    </form>`}
    ${!editing && html`<button class="link" onClick=${() => setEditing(true)}>Alterar configuração do Supabase</button>`}
  </section>`;
}

export function Settings() {
  const db = useDB();
  const s = db.settings;
  const [newCur, setNewCur] = useState('');

  const onImport = e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    file.text().then(async text => {
      let data;
      try { data = importBackup(JSON.parse(text)); } catch (err) { return toast(err.message || 'Arquivo inválido.'); }
      const mode = await ask('Como importar este backup?', {
        detail: 'Juntar mantém o que já existe aqui e acrescenta o que vier do arquivo. Para substituir tudo, use “Apagar todos os dados” antes.',
        ok: 'Juntar com os dados atuais',
      });
      if (!mode) return;
      replaceAll(merge(getDB(), data));
      toast('Backup importado');
    });
  };

  const addCur = () => {
    const c = newCur.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(c)) return toast('Use o código de 3 letras, ex.: EUR.');
    if (s.currencies.includes(c)) return toast(c + ' já está na lista.');
    setSettings({ currencies: [...s.currencies, c], rates: { ...s.rates, [c]: s.rates[c] || 1 } });
    setNewCur('');
  };

  const wipe = async () => {
    if (!(await ask('Apagar todos os dados?', { detail: 'Lançamentos, cartões, fixos, metas e investimentos deste aparelho serão apagados. Se a sincronização estiver ativa, a nuvem também. Exporte um backup antes se quiser guardar.', ok: 'Apagar tudo', danger: true }))) return;
    const fresh = blankDB();
    // Lápides para tudo o que existia, para que outros aparelhos também apaguem.
    const now = Date.now();
    const deleted = { ...getDB().deleted };
    for (const col of ['categories', 'accounts', 'cards', 'tx', 'recurring', 'budgets', 'goals', 'assets', 'ops', 'dividends']) getDB()[col].forEach(x => (deleted[x.id] = now));
    fresh.categories = fresh.categories.map(c => ({ ...c, id: c.id + '_' + now.toString(36), u: now }));
    fresh.accounts = fresh.accounts.map(a => ({ ...a, id: a.id + '_' + now.toString(36), u: now }));
    replaceAll({ ...fresh, deleted, settings: { ...fresh.settings, u: now } });
    toast('Dados apagados');
  };

  const cats = k => db.categories.filter(c => c.kind === k);

  return html`<div class="page">
    <header class="page-head"><h1>Ajustes</h1></header>
    <div class="grid">
      <${SyncPanel} />

      <section class="panel">
        <header class="panel-head"><h2>Aparência</h2></header>
        <${Seg} label="Tema" value=${s.theme} onChange=${theme => setSettings({ theme })} options=${[['auto', 'Automático'], ['light', 'Claro'], ['dark', 'Escuro']]} />
      </section>

      <section class="panel">
        <header class="panel-head"><h2>Moedas e câmbio</h2></header>
        <${Field} label="Moeda principal"><${Select} value=${s.base} onChange=${e => setSettings({ base: e.target.value })}>${s.currencies.map(c => html`<option value=${c}>${c}</option>`)}<//><//>
        <p class="muted small">Valores em outras moedas são convertidos para ${s.base} nos totais usando a cotação abaixo.</p>
        ${s.currencies.filter(c => c !== s.base).map(c => html`<${Field} key=${c} label=${`1 ${c} vale`}>
          <${AmountInput} value=${s.rates[c]} cur=${s.base} onInput=${v => setSettings({ rates: { ...s.rates, [c]: v } })} /><//>`)}
        <div class="inline-add"><input value=${newCur} maxlength="3" placeholder="EUR" aria-label="Nova moeda" onInput=${e => setNewCur(e.target.value)} /><button class="btn sm" onClick=${addCur}>Adicionar moeda</button></div>
      </section>

      <section class="panel">
        <header class="panel-head"><h2>Categorias</h2></header>
        ${[['out', 'Gastos'], ['in', 'Entradas']].map(([k, l]) => html`<h3 class="sub-h">${l}</h3>
          <div class="chips">${cats(k).map(c => html`<button class="chip" key=${c.id} onClick=${() => openSheet(CategoryForm, { cat: c })}><${Dot} color=${c.color} />${c.name}</button>`)}
            <button class="chip ghost" onClick=${() => openSheet(CategoryForm, { kind: k })}>${Icon('plus', 16)} Nova</button></div>`)}
      </section>

      <section class="panel">
        <header class="panel-head"><h2>Backup</h2></header>
        <p class="muted small">Baixe uma cópia de todos os dados em .json. Também importa backups do app antigo (controle-financeiro.html).</p>
        <div class="btn-row">
          <button class="btn" onClick=${exportBackup}>Exportar backup</button>
          <label class="btn">Importar backup<input type="file" accept="application/json,.json" hidden onChange=${onImport} /></label>
        </div>
        <hr />
        <button class="btn danger-ghost" onClick=${wipe}>Apagar todos os dados</button>
      </section>
    </div>
  </div>`;
}
