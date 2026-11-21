// Sincronização com o Supabase. O documento inteiro fica numa linha da tabela
// `finance_state` (uma por usuário, protegida por RLS). A cada mudança local,
// enviamos depois de 1,5 s; ao abrir o app ou voltar a ele, buscamos e mesclamos.

import { getDB, subscribe, replaceAll, merge, isDirty, markClean, getVersion } from './store.js';

const CFG_KEY = 'controle_sync_cfg';
let client = null;
let user = null;
let timer = null;
let busy = false;
let status = { state: 'off', at: null, error: null };
const listeners = new Set();

const setStatus = patch => { status = { ...status, ...patch }; listeners.forEach(fn => fn(status)); };
export const getStatus = () => status;
export const getUser = () => user;
export const onStatus = fn => { listeners.add(fn); return () => listeners.delete(fn); };

export function getConfig() {
  try { return JSON.parse(localStorage.getItem(CFG_KEY)) || window.APP_CONFIG || null; } catch { return window.APP_CONFIG || null; }
}

export function saveConfig(cfg) {
  localStorage.setItem(CFG_KEY, JSON.stringify(cfg));
  client = null;
}

function loadLib() {
  if (window.supabase) return Promise.resolve();
  return new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = new URL('./vendor/supabase.js', import.meta.url).href;
    s.onload = ok; s.onerror = () => fail(new Error('Não foi possível carregar o módulo de sincronização.'));
    document.head.appendChild(s);
  });
}

async function getClient() {
  const cfg = getConfig();
  if (!cfg?.url || !cfg?.key) return null;
  if (client) return client;
  await loadLib();
  client = window.supabase.createClient(cfg.url, cfg.key, { auth: { persistSession: true, autoRefreshToken: true } });
  return client;
}

export async function init() {
  const sb = await getClient().catch(e => (setStatus({ state: 'error', error: e.message }), null));
  if (!sb) return setStatus({ state: 'off' });
  const { data } = await sb.auth.getSession();
  user = data.session?.user || null;
  sb.auth.onAuthStateChange((_e, session) => {
    user = session?.user || null;
    setStatus({ state: user ? 'idle' : 'signedout' });
  });
  setStatus({ state: user ? 'idle' : 'signedout' });
  if (user) await pull();

  subscribe(() => { if (user && isDirty()) schedulePush(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && user) pull(); });
  window.addEventListener('online', () => user && pull());
  setInterval(() => user && document.visibilityState === 'visible' && pull(), 60_000);
}

export async function signIn(email, password) {
  const sb = await getClient();
  if (!sb) throw new Error('Configure o endereço e a chave do Supabase primeiro.');
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw new Error(error.message === 'Invalid login credentials' ? 'E-mail ou senha incorretos.' : error.message);
  await pull();
}

export async function signUp(email, password) {
  const sb = await getClient();
  if (!sb) throw new Error('Configure o endereço e a chave do Supabase primeiro.');
  const { data, error } = await sb.auth.signUp({ email, password });
  if (error) throw new Error(error.message);
  if (!data.session) return 'confirm';
  await pull();
  return 'ok';
}

export async function signOut() {
  const sb = await getClient();
  await sb?.auth.signOut();
  user = null;
  setStatus({ state: 'signedout' });
}

function schedulePush() {
  clearTimeout(timer);
  timer = setTimeout(() => pull(), 1500);
}

// Busca o remoto, mescla com o local e envia o resultado se houver novidade local.
export async function pull() {
  if (busy || !user) return;
  if (!navigator.onLine) return setStatus({ state: 'offline' });
  busy = true;
  setStatus({ state: 'syncing' });
  try {
    const sb = await getClient();
    const { data: row, error } = await sb.from('finance_state').select('data, updated_at').eq('user_id', user.id).maybeSingle();
    if (error) throw error;
    const v0 = getVersion();
    const local = getDB();
    const merged = row?.data ? merge(local, row.data) : local;
    const changedLocally = isDirty() || !row;
    if (getVersion() !== v0) return; // houve edição durante a busca; o finally reagenda
    if (row?.data) replaceAll(merged, { markDirty: false });
    if (changedLocally) {
      const { error: e2 } = await sb.from('finance_state').upsert({ user_id: user.id, data: merged, updated_at: new Date().toISOString() });
      if (e2) throw e2;
    }
    if (getVersion() === v0) markClean();
    setStatus({ state: 'idle', at: new Date(), error: null });
  } catch (e) {
    console.warn('sync', e);
    setStatus({ state: 'error', error: e.message || String(e) });
  } finally {
    busy = false;
    if (isDirty()) schedulePush();
  }
}
