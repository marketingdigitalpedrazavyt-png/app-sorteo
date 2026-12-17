#!/usr/bin/env node
// Conexión con la Graph API de Meta (Instagram + Facebook). Requiere Node 18+.
// Uso:
//   node tools/meta.js me                    -> (Instagram login) verifica la conexión y muestra tu cuenta
//   node tools/meta.js pages                 -> lista tus páginas y su cuenta de Instagram vinculada
//   node tools/meta.js ig-media <igUserId>   -> últimas publicaciones de Instagram (id, link, texto)
//   node tools/meta.js ig <mediaId>          -> baja TODOS los comentarios (y respuestas) de un post de Instagram
//   node tools/meta.js fb-posts <pageId>     -> últimas publicaciones de la página de Facebook
//   node tools/meta.js fb <postId> <pageId>  -> baja todos los comentarios de un post de Facebook
// Resultado: data/comentarios.json y data/comentarios.txt (formato listo para pegar en admin/index.html)
const fs = require('fs');
const path = require('path');

// --- .env sin dependencias ---
const envFile = path.join(__dirname, '..', '.env');
if (fs.existsSync(envFile)) {
  for (const l of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = l.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
    if (m && !l.trim().startsWith('#')) process.env[m[1]] ??= m[2].replace(/^["']|["']$/g, '');
  }
}
const TOKEN = process.env.META_TOKEN;
const V = process.env.GRAPH_VERSION || 'v27.0';
// META_API=instagram (Inicio de sesión de Instagram, por defecto) o facebook (Inicio de sesión de Facebook)
const MODE = (process.env.META_API || 'instagram').toLowerCase();
const BASE = MODE === 'facebook' ? 'https://graph.facebook.com' : 'https://graph.instagram.com';
if (!TOKEN || TOKEN.startsWith('pegá')) { console.error('Falta META_TOKEN en el archivo .env'); process.exit(1); }

async function api(pathOrUrl, params = {}, token = TOKEN) {
  const url = pathOrUrl.startsWith('http') ? new URL(pathOrUrl) : new URL(`${BASE}/${V}/${pathOrUrl}`);
  if (!pathOrUrl.startsWith('http')) { for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v); url.searchParams.set('access_token', token); }
  const r = await fetch(url);
  const j = await r.json();
  if (j.error) throw new Error(`Meta: ${j.error.message} (code ${j.error.code})`);
  return j;
}
async function all(p, params, token) {
  const out = []; let j = await api(p, { limit: 100, ...params }, token);
  while (true) {
    out.push(...(j.data || []));
    if (!j.paging || !j.paging.next) break;
    j = await api(j.paging.next);
  }
  return out;
}
function save(rows) {
  fs.mkdirSync(path.join(__dirname, '..', 'data'), { recursive: true });
  fs.writeFileSync(path.join(__dirname, '..', 'data', 'comentarios.json'), JSON.stringify(rows, null, 2));
  const txt = rows.map(r => `${r.usuario}: ${r.texto.replace(/\s*\n\s*/g, ' ')} | ${(r.fecha || '').slice(0, 16)}`).join('\n');
  fs.writeFileSync(path.join(__dirname, '..', 'data', 'comentarios.txt'), txt);
  console.log(`✔ ${rows.length} comentarios guardados en data/comentarios.json y data/comentarios.txt`);
}

const cmds = {
  async pages() {
    const pages = await all('me/accounts', { fields: 'id,name,instagram_business_account{id,username}' });
    if (!pages.length) return console.log('No se encontraron páginas. Revisá los permisos del token (pages_show_list).');
    for (const p of pages) console.log(`Página: ${p.name}  (id ${p.id})  ·  Instagram: ${p.instagram_business_account ? '@' + p.instagram_business_account.username + ' (id ' + p.instagram_business_account.id + ')' : 'NO vinculado'}`);
  },
  async me() {
    const u = await api('me', { fields: 'user_id,username,account_type,followers_count,media_count' });
    console.log(`✔ Conectado como @${u.username} (${u.account_type}) · id ${u.user_id} · ${u.followers_count} seguidores · ${u.media_count} publicaciones`);
  },
  async 'ig-media'(igId = 'me') {
    const m = await api(`${igId}/media`, { fields: 'id,caption,permalink,timestamp,comments_count', limit: 15 });
    for (const x of m.data) console.log(`${x.id} · ${x.timestamp.slice(0, 10)} · ${x.comments_count} comentarios · ${x.permalink}\n   ${(x.caption || '').slice(0, 80).replace(/\n/g, ' ')}`);
  },
  async ig(mediaId) {
    const rows = [];
    const cs = await all(`${mediaId}/comments`, { fields: 'id,text,username,timestamp,replies{id,text,username,timestamp}' });
    for (const c of cs) {
      rows.push({ id: c.id, usuario: c.username, texto: c.text || '', fecha: c.timestamp });
      for (const r of (c.replies && c.replies.data) || []) rows.push({ id: r.id, usuario: r.username, texto: r.text || '', fecha: r.timestamp, respuestaA: c.id });
    }
    save(rows);
  },
  async 'fb-posts'(pageId) {
    const pageToken = (await api(pageId, { fields: 'access_token' })).access_token;
    const p = await api(`${pageId}/posts`, { fields: 'id,message,created_time,permalink_url', limit: 15 }, pageToken);
    for (const x of p.data) console.log(`${x.id} · ${x.created_time.slice(0, 10)} · ${x.permalink_url}\n   ${(x.message || '').slice(0, 80).replace(/\n/g, ' ')}`);
  },
  async fb(postId, pageId) {
    if (!pageId) throw new Error('Uso: node tools/meta.js fb <postId> <pageId>');
    const pageToken = (await api(pageId, { fields: 'access_token' })).access_token;
    const cs = await all(`${postId}/comments`, { fields: 'id,message,from{id,name},created_time', filter: 'stream' }, pageToken);
    save(cs.map(c => ({ id: c.id, usuario: c.from ? c.from.name : '(sin nombre)', usuarioId: c.from && c.from.id, texto: c.message || '', fecha: c.created_time })));
  }
};

const [cmd, ...args] = process.argv.slice(2);
if (!cmds[cmd]) { console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(1, 10).join('\n').replace(/^\/\/ ?/gm, '')); process.exit(0); }
cmds[cmd](...args).catch(e => { console.error('✖', e.message); process.exit(1); });
