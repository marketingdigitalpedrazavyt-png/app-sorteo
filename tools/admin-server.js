#!/usr/bin/env node
// Panel de administración del sorteo. Uso: node tools/admin-server.js  ->  http://localhost:3100
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const core = require('./lib/core');
core.loadEnv();
const cfg = core.cfg;

const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, 'data');
const ADMIN = path.join(ROOT, 'admin');
const F_COM = path.join(DATA, 'comentarios.json');
const F_EST = path.join(DATA, 'estado.json');
const PUBLIC = path.join(ROOT, 'public');
const PORT = +process.env.ADMIN_PORT || 3100;
const HOST = process.env.ADMIN_HOST || '127.0.0.1';
fs.mkdirSync(DATA, { recursive: true });

const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeJson = (f, o) => { fs.writeFileSync(f + '.tmp', JSON.stringify(o, null, 2)); fs.renameSync(f + '.tmp', f); };
let estado = readJson(F_EST, { sorteo: null, publicado: false, actualizado: null, log: [] });
const save = () => writeJson(F_EST, estado);
const log = (accion, detalle = '') => { estado.log.push({ t: new Date().toISOString(), accion, detalle }); save(); };
const cierre = () => core.parseHasta(cfg.hasta);
const err = (msg, code = 400) => Object.assign(new Error(msg), { code });

function datosGanador() {
  const s = estado.sorteo; const g = s.lista[s.ganador];
  return { usuario: g.usuario, foto: (s.fotos || {})[s.ganador] || '', comentario: g.texto, premio: cfg.premio, semilla: s.semilla, fechaSorteo: s.fecha, total: s.orden.length, participantes: Object.values(s.lista).map(x => x.usuario) };
}
let grabando = false;

/* Carga o quita al ganador en el servidor (Netlify), donde lo lee la página pública */
async function servidor(body) {
  const site = (process.env.SITE_URL || '').replace(/\/$/, ''), key = process.env.ADMIN_KEY;
  if (!site || !key) throw err('Falta SITE_URL y ADMIN_KEY en el archivo .env (se completan al desplegar el sitio).', 409);
  let r;
  try { r = await fetch(site + '/.netlify/functions/publicar-ganador', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-admin-key': key }, body: JSON.stringify(body) }); }
  catch { throw err('No se pudo conectar con el servidor. Revisá tu conexión.', 502); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw err('El servidor rechazó el pedido: ' + (j.error || r.status), 502);
}

/* ---------- vista para el panel ---------- */
function vista() {
  const rows = readJson(F_COM, []);
  const c = core.computeEntries(rows);
  const s = estado.sorteo;
  const persona = u => { const p = s.lista[u]; return { usuario: p.usuario, texto: p.texto, fecha: p.fecha, comentarios: p.comentarios, perfil: 'https://www.instagram.com/' + p.usuario + '/', foto: (s.fotos || {})[u] || null }; };
  let sorteo = null;
  if (s) {
    const ganador = s.ganador ? persona(s.ganador) : null;
    const candidato = !s.ganador && s.pos < s.orden.length ? { ...persona(s.orden[s.pos]), numero: s.rondas.length + 1 } : null;
    sorteo = {
      semilla: s.semilla, fecha: s.fecha, prueba: s.prueba, video: s.video ? '/videos/' + s.video : null, total: s.orden.length, rondas: s.rondas.map(r => ({ ...r, usuario: s.lista[r.usuario].usuario })),
      ganador, candidato, agotado: !s.ganador && s.pos >= s.orden.length
    };
  }
  return {
    config: { postUrl: cfg.postUrl, perfilUrl: cfg.perfilUrl, premio: cfg.premio, cierre: cierre().toISOString(), cierreTxt: cfg.hasta, tope: cfg.tope, minMenciones: cfg.minMenciones },
    ahora: Date.now(), grabando, actualizado: estado.actualizado, publicado: estado.publicado,
    stats: { comentarios: rows.length, validos: c.comentariosValidos, participantes: c.entries.length, descartados: c.descartados },
    participantes: c.entries.map(e => ({ usuario: e.usuario, comentarios: e.validos, texto: e.comentarios[0].texto, fecha: e.comentarios[0].fecha })),
    sorteo
  };
}

/* ---------- acciones ---------- */
const acciones = {
  async actualizar() {
    const rows = await core.fetchComments();
    writeJson(F_COM, rows);
    estado.actualizado = new Date().toISOString();
    log('actualizar', `${rows.length} comentarios`);
  },
  sortear() {
    if (estado.sorteo) throw err('Ya hay un sorteo en curso. Para hacer otro, primero reiniciá el actual.', 409);
    const { entries } = core.computeEntries(readJson(F_COM, []));
    if (!entries.length) throw err('No hay participantes válidos para sortear.');
    const semilla = crypto.randomBytes(8).toString('hex');
    const rng = core.makeRng(semilla + '|' + entries.map(e => e.usuario + ':' + e.tickets).join(','));
    const orden = core.pick(entries, entries.length, rng).map(e => e.usuario.toLowerCase());
    const lista = {};
    for (const e of entries) lista[e.usuario.toLowerCase()] = { usuario: e.usuario, texto: e.comentarios[0].texto, fecha: e.comentarios[0].fecha, comentarios: e.validos, chances: e.tickets };
    estado.sorteo = { semilla, fecha: new Date().toISOString(), prueba: Date.now() < cierre().getTime(), orden, pos: 0, lista, rondas: [], ganador: null, fotos: {} };
    log('sortear', `${entries.length} participantes${estado.sorteo.prueba ? ' (PRUEBA)' : ''}`);
  },
  foto({ usuario, foto }) {
    const s = estado.sorteo;
    if (!s) throw err('No hay un sorteo en curso.', 409);
    const u = String(usuario || '').toLowerCase();
    if (u !== s.ganador && u !== s.orden[s.pos]) throw err('Solo se puede cargar la foto del candidato actual o del ganador.', 409);
    s.fotos = s.fotos || {};
    if (!foto) { delete s.fotos[u]; log('foto quitada', '@' + s.lista[u].usuario); return; }
    if (!/^data:image\/(jpeg|png|webp);base64,/.test(foto)) throw err('Formato de foto no válido.');
    s.fotos[u] = foto; log('foto cargada', '@' + s.lista[u].usuario);
  },
  validar({ usuario, seguido, like, motivo }) {
    const s = estado.sorteo;
    if (!s || s.ganador || s.pos >= s.orden.length) throw err('No hay un candidato para validar.', 409);
    const actual = s.orden[s.pos];
    if (String(usuario).toLowerCase() !== actual) throw err('Ese usuario ya no es el candidato actual. Actualizá la página.', 409);
    if (typeof seguido !== 'boolean' || typeof like !== 'boolean') throw err('Indicá si nos sigue y si dio me gusta.');
    const r = { usuario: actual, seguido, like, fecha: new Date().toISOString() };
    if (seguido && like) { r.resultado = 'cumple'; s.rondas.push(r); s.ganador = actual; log('ganador confirmado', '@' + s.lista[actual].usuario); return; }
    const faltas = [!seguido && 'No nos sigue', !like && 'No dio me gusta'].filter(Boolean).join(' y ');
    r.resultado = 'no_cumple'; r.motivo = faltas + (motivo ? ' · ' + String(motivo).slice(0, 200) : '');
    s.rondas.push(r); s.pos++; delete (s.fotos || {})[actual];
    log('no cumple', `@${s.lista[actual].usuario}: ${r.motivo}`);
  },
  async descartar({ motivo }) {
    const s = estado.sorteo;
    if (!s || !s.ganador) throw err('No hay un ganador confirmado.', 409);
    if (estado.publicado) await servidor({ accion: 'despublicar' });
    s.rondas.push({ usuario: s.ganador, resultado: 'descartado', motivo: String(motivo || 'Descartado por el administrador').slice(0, 200), fecha: new Date().toISOString() });
    log('ganador descartado', '@' + s.lista[s.ganador].usuario);
    delete (s.fotos || {})[s.ganador]; s.ganador = null; s.pos++;
    if (estado.publicado) { estado.publicado = false; log('despublicado'); }
    save();
  },
  async publicar() {
    const s = estado.sorteo;
    if (!s || !s.ganador) throw err('Primero confirmá a un ganador.', 409);
    if (s.prueba) throw err('Este sorteo se hizo ANTES del cierre de participación, así que fue de prueba y no se puede publicar. Reiniciá y sorteá después del cierre.', 409);
    const d = datosGanador();
    await servidor({ accion: 'publicar', ganador: d });
    estado.publicado = true; log('publicado en el servidor', '@' + d.usuario + (d.foto ? ' con foto' : ' sin foto'));
  },
  async grabar() {
    const s = estado.sorteo;
    if (!s || !s.ganador) throw err('Primero confirmá a un ganador.', 409);
    if (grabando) throw err('Ya se está grabando un video. Esperá a que termine.', 409);
    grabando = true;
    try {
      const archivo = `sorteo-${s.lista[s.ganador].usuario.replace(/[^\w.-]/g, '')}-${Date.now()}.mp4`;
      await require('./lib/grabar').grabarVideo(datosGanador(), { segundos: 8, salida: path.join(DATA, 'videos', archivo) });
      s.video = archivo; log('video generado', archivo);
    } catch (e) { throw err('No se pudo grabar el video: ' + e.message, 500); }
    finally { grabando = false; }
  },
  reiniciar({ confirmar }) {
    if (confirmar !== true) throw err('Falta confirmar.');
    if (estado.publicado) throw err('Hay un ganador publicado. Descartalo primero para poder reiniciar.', 409);
    if (estado.sorteo) {
      fs.mkdirSync(path.join(DATA, 'historial'), { recursive: true });
      writeJson(path.join(DATA, 'historial', 'sorteo-' + Date.now() + '.json'), estado.sorteo);
    }
    estado.sorteo = null; log('reiniciar');
  }
};

/* ---------- HTTP ---------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.mp4': 'video/mp4' };
const send = (res, code, body, type = 'application/json; charset=utf-8') => { res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };

http.createServer(async (req, res) => {
  try {
    if (process.env.ADMIN_PASSWORD) {
      const m = (req.headers.authorization || '').match(/^Basic (.+)$/);
      const pass = m ? Buffer.from(m[1], 'base64').toString().split(':').slice(1).join(':') : null;
      if (pass !== process.env.ADMIN_PASSWORD) { res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Sorteo"' }); return res.end('Acceso restringido'); }
    }
    if (!process.env.ADMIN_HOST && !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '')) return send(res, 403, { error: 'Host no permitido' });
    const url = new URL(req.url, 'http://x');

    if (url.pathname === '/api/estado' && req.method === 'GET') return send(res, 200, vista());
    if (url.pathname.startsWith('/api/') && req.method === 'POST') {
      if (req.headers['x-admin'] !== '1') return send(res, 403, { error: 'Solicitud no permitida' });
      const accion = acciones[url.pathname.slice(5)];
      if (!accion) return send(res, 404, { error: 'No existe' });
      let raw = ''; for await (const ch of req) { raw += ch; if (raw.length > 8e6) throw err('Archivo demasiado grande', 413); }
      await accion(raw ? JSON.parse(raw) : {});
      return send(res, 200, vista());
    }
    if (url.pathname.startsWith('/videos/')) {
      const f = path.join(DATA, 'videos', path.basename(url.pathname));
      if (!fs.existsSync(f)) return send(res, 404, 'No encontrado', 'text/plain');
      res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': fs.statSync(f).size, 'Content-Disposition': 'inline; filename="' + path.basename(f) + '"' });
      return fs.createReadStream(f).pipe(res);
    }
    // estáticos
    let p = url.pathname === '/' ? '/index.html' : url.pathname;
    const base = p.startsWith('/img/') ? PUBLIC : ADMIN;
    const file = path.normalize(path.join(base, p));
    if (!file.startsWith(base) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return send(res, 404, 'No encontrado', 'text/plain');
    send(res, 200, fs.readFileSync(file), MIME[path.extname(file)] || 'application/octet-stream');
  } catch (e) {
    send(res, e.code || 500, { error: e.message });
  }
}).listen(PORT, HOST, () => console.log(`Panel del sorteo: http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}${process.env.ADMIN_PASSWORD ? '  (con contraseña)' : ''}`));
