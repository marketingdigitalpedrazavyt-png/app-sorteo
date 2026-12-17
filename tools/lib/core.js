'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const cfg = require('../config');

function loadEnv() {
  const f = path.join(__dirname, '..', '..', '.env');
  if (!fs.existsSync(f)) return;
  for (const l of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
    const m = l.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
    if (m && !l.trim().startsWith('#')) process.env[m[1]] ??= m[2].replace(/^["']|["']$/g, '');
  }
}

/* Aleatoriedad verificable: SHA-256 con contador, sin sesgo */
function makeRng(seed) {
  let counter = 0, buf = Buffer.alloc(0), pos = 0;
  const u32 = () => {
    if (pos + 4 > buf.length) { buf = crypto.createHash('sha256').update(seed + '|' + (counter++)).digest(); pos = 0; }
    const v = buf.readUInt32BE(pos); pos += 4; return v;
  };
  return n => { const lim = Math.floor(0x100000000 / n) * n; let v; do { v = u32(); } while (v >= lim); return v % n; };
}
function pick(pool, count, rng) {
  pool = pool.map(e => ({ ...e })); const out = [];
  while (out.length < count && pool.length) {
    const total = pool.reduce((s, e) => s + e.tickets, 0);
    let r = rng(total), i = 0;
    while (r >= pool[i].tickets) { r -= pool[i].tickets; i++; }
    out.push(pool[i]); pool.splice(i, 1);
  }
  return out;
}

const parseHasta = txt => new Date(txt + (/[zZ]|[+-]\d\d:?\d\d$/.test(txt) ? '' : '-03:00'));

/* Comentarios -> participantes válidos */
function computeEntries(rows, o = {}) {
  const tope = o.tope ?? cfg.tope, minM = o.minMenciones ?? cfg.minMenciones;
  const hasta = parseHasta(o.hasta ?? cfg.hasta);
  const excl = new Set([cfg.owner, ...(o.excluir || [])].map(s => s.toLowerCase()));
  const por = new Map(); const descartados = {}; let validos = 0;
  const why = k => descartados[k] = (descartados[k] || 0) + 1;
  for (const c of rows) {
    const u = String(c.usuario || '').toLowerCase();
    if (!u) { why('sin usuario'); continue; }
    if (excl.has(u)) { why('cuenta del sorteo'); continue; }
    if (c.fecha && new Date(c.fecha) > hasta) { why('posterior al cierre'); continue; }
    const ments = [...new Set(((c.texto || '').match(/@[\w.]+/g) || []).map(m => m.slice(1).toLowerCase().replace(/\.$/, '')))]
      .filter(m => m !== u && m !== cfg.owner);
    if (ments.length < minM) { why(`menos de ${minM} menciones`); continue; }
    validos++;
    const e = por.get(u) || { usuario: c.usuario, validos: 0, comentarios: [] };
    e.validos++; e.comentarios.push({ texto: c.texto, fecha: c.fecha }); por.set(u, e);
  }
  const entries = [...por.values()].map(e => ({ ...e, tickets: Math.min(e.validos, tope) }))
    .sort((a, b) => a.usuario.localeCompare(b.usuario));
  return { entries, descartados, comentariosValidos: validos };
}

/* Descarga de comentarios desde Meta */
async function fetchComments(mediaId = cfg.postId) {
  const token = process.env.META_TOKEN;
  if (!token || token.startsWith('pegá')) throw new Error('Falta META_TOKEN en el archivo .env');
  const V = process.env.GRAPH_VERSION || 'v27.0';
  const BASE = (process.env.META_API || 'instagram').toLowerCase() === 'facebook' ? 'https://graph.facebook.com' : 'https://graph.instagram.com';
  const call = async url => { const j = await (await fetch(url)).json(); if (j.error) throw new Error('Meta: ' + j.error.message); return j; };
  let j = await call(`${BASE}/${V}/${mediaId}/comments?fields=${encodeURIComponent('id,text,username,timestamp,replies{id,text,username,timestamp}')}&limit=100&access_token=${token}`);
  const rows = [];
  while (true) {
    for (const c of j.data || []) {
      rows.push({ id: c.id, usuario: c.username, texto: c.text || '', fecha: c.timestamp });
      for (const r of (c.replies && c.replies.data) || []) rows.push({ id: r.id, usuario: r.username, texto: r.text || '', fecha: r.timestamp, respuestaA: c.id });
    }
    if (!j.paging || !j.paging.next) break;
    j = await call(j.paging.next);
  }
  return rows;
}

/* Solo comentarios nuevos: corta apenas encuentra uno ya conocido (Instagram los devuelve del más nuevo al más viejo) */
async function fetchNewComments(known = new Set(), mediaId = cfg.postId) {
  const token = process.env.META_TOKEN;
  if (!token) throw new Error('Falta META_TOKEN');
  const V = process.env.GRAPH_VERSION || 'v27.0';
  const BASE = (process.env.META_API || 'instagram').toLowerCase() === 'facebook' ? 'https://graph.facebook.com' : 'https://graph.instagram.com';
  const call = async url => { const j = await (await fetch(url)).json(); if (j.error) throw new Error('Meta: ' + j.error.message); return j; };
  let j = await call(`${BASE}/${V}/${mediaId}/comments?fields=${encodeURIComponent('id,text,username,timestamp,replies{id,text,username,timestamp}')}&limit=100&access_token=${token}`);
  const fresh = [];
  outer: while (true) {
    for (const c of j.data || []) {
      if (known.has(c.id)) break outer;
      fresh.push({ id: c.id, usuario: c.username, texto: (c.text || '').slice(0, 400), fecha: c.timestamp });
      for (const r of (c.replies && c.replies.data) || []) fresh.push({ id: r.id, usuario: r.username, texto: (r.text || '').slice(0, 400), fecha: r.timestamp });
    }
    if (!j.paging || !j.paging.next) break;
    j = await call(j.paging.next);
  }
  return fresh;
}

module.exports = { loadEnv, makeRng, pick, parseHasta, computeEntries, fetchComments, fetchNewComments, cfg };
