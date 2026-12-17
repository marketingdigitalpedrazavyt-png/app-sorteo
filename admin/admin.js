'use strict';
const $ = id => document.getElementById(id);
let S = null;                       // último estado del servidor
let resp = { seguido: null, like: null, motivo: '' };

const fmt = d => d ? new Date(d).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null) e.append(k.nodeType ? k : document.createTextNode(k));
  return e;
}
function aviso(text, error) { const m = $('msg'); m.hidden = !text; m.textContent = text || ''; m.className = 'msg' + (error ? ' error' : ''); if (text && !error) setTimeout(() => { if (m.textContent === text) m.hidden = true; }, 5000); }

async function llamar(accion, body) {
  try {
    const r = await fetch('/api/' + accion, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-admin': '1' }, body: JSON.stringify(body || {}) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || 'Error');
    S = j; return j;
  } catch (e) { aviso(e.message, true); throw e; }
}
async function cargar() { const r = await fetch('/api/estado', { cache: 'no-store' }); S = await r.json(); }

/* ---------- render ---------- */
function render() {
  const c = S.config, st = S.stats;
  $('premio').textContent = '🎁 ' + c.premio;
  const abierto = S.ahora < new Date(c.cierre).getTime();
  $('cierre').textContent = (abierto ? '⏳ Participación abierta hasta ' : '🔒 Participación cerrada el ') + fmt(c.cierre);
  $('cierre').className = 'pill' + (abierto ? '' : ' closed');
  $('minM').textContent = c.minMenciones;
  $('topeTxt').textContent = c.tope === 1 ? '1 chance por persona' : `hasta ${c.tope} chances por persona`;

  const desc = Object.entries(st.descartados).map(([k, v]) => `${v} ${k}`).join(' · ') || 'ninguno';
  const stats = $('stats'); stats.replaceChildren(
    stat(st.comentarios, 'Comentarios leídos', S.actualizado ? 'Actualizado ' + fmt(S.actualizado) : 'Todavía no actualizaste'),
    stat(st.participantes, 'Participantes válidos', `${st.validos} comentarios válidos`),
    stat(st.comentarios - st.validos, 'Descartados', desc));

  renderSorteo(abierto);
  renderTabla();
}
const stat = (n, label, small) => el('div', { class: 'stat' }, el('b', { text: n }), el('span', { text: label }), el('small', { text: small }));

function renderTabla() {
  const q = $('buscar').value.trim().toLowerCase();
  const rows = S.participantes.filter(p => !q || p.usuario.toLowerCase().includes(q));
  $('cantPart').textContent = rows.length === S.participantes.length ? S.participantes.length : `${rows.length} de ${S.participantes.length}`;
  $('tbl').querySelector('tbody').replaceChildren(...rows.map(p => el('tr', {},
    el('td', {}, el('a', { href: 'https://www.instagram.com/' + p.usuario + '/', target: '_blank', rel: 'noopener', text: '@' + p.usuario })),
    el('td', { text: p.comentarios }), el('td', { text: p.texto }), el('td', { text: fmt(p.fecha) }))));
}

function renderSorteo(abierto) {
  const b = $('sorteoBody'); b.replaceChildren();
  const s = S.sorteo;

  if (!s) {
    if (abierto) b.append(el('div', { class: 'warn', text: `La participación sigue abierta hasta el ${fmt(S.config.cierre)}. Si sorteás ahora será un sorteo de PRUEBA: sirve para practicar, pero no se puede publicar.` }));
    else b.append(el('p', { class: 'hint', text: 'La participación está cerrada. Actualizá los comentarios por última vez y sorteá.' }));
    b.append(el('p', { class: 'hint', text: `Se sortea entre los ${S.stats.participantes} participantes validados. Después tenés que verificar a mano que cumpla los requisitos.` }));
    b.append(el('button', { class: 'btn gold big', text: abierto ? '🎅 Sortear (prueba)' : '🎅 ¡Sortear!', disabled: !S.stats.participantes, onclick: async () => { await llamar('sortear'); resp = { seguido: null, like: null, motivo: '' }; render(); } }));
    return;
  }

  if (s.prueba) b.append(el('div', { class: 'warn', text: '⚠️ SORTEO DE PRUEBA: se hizo antes del cierre de participación. No se puede publicar. Cuando cierre, reinicialo y sorteá de nuevo.' }));

  if (s.ganador) {
    const g = s.ganador;
    b.append(el('div', { class: 'win' },
      el('p', { class: 'ok', text: '✅ Ganador confirmado: cumple todos los requisitos' }),
      el('h3', { text: '@' + g.usuario }),
      el('blockquote', { text: g.texto, style: 'font-style:italic' }),
      fotoBlock(g),
      videoBlock(s),
      el('div', { class: 'row', style: 'justify-content:center' },
        el('button', { class: 'btn green big', id: 'btnPub', text: S.publicado ? '↻ Volver a publicar' : '🚀 Publicar en el servidor', disabled: s.prueba, onclick: publicar }),
        el('a', { class: 'btn ghost', href: g.perfil, target: '_blank', rel: 'noopener', text: 'Abrir perfil' }),
        el('button', { class: 'btn link', text: 'Descartar ganador', onclick: descartar })),
      S.publicado ? el('p', { class: 'ok', text: '✔ Publicado en el servidor. La página lo mostrará el 24/12 a las 10:00.' }) : null));
  } else if (s.candidato) {
    const k = s.candidato;
    b.append(el('div', { class: 'cand' },
      el('div', { class: 'n', text: s.rondas.length ? `Candidato nº ${k.numero} (el anterior no cumplió)` : 'Candidato sorteado' }),
      el('h3', { text: '@' + k.usuario }),
      el('blockquote', { text: k.texto }),
      el('div', { class: 'row' },
        el('a', { class: 'btn ghost', href: k.perfil, target: '_blank', rel: 'noopener', text: '👤 Abrir perfil' }),
        el('a', { class: 'btn ghost', href: S.config.postUrl, target: '_blank', rel: 'noopener', text: '📸 Abrir posteo (ver “Me gusta”)' })),
      fotoBlock(k),
      el('div', { class: 'check' },
        pregunta('seguido', '¿Nos sigue?', 'Buscá su usuario en los seguidores de @pedrazaviajes'),
        pregunta('like', '¿Le dio me gusta al posteo?', 'Buscá su usuario en la lista de “Me gusta”')),
      el('input', { type: 'text', id: 'motivo', value: resp.motivo, placeholder: 'Nota opcional (ej: perfil privado, cuenta falsa…)', oninput: e => { resp.motivo = e.target.value; } }),
      el('div', { class: 'row' },
        el('button', { class: 'btn green big', id: 'btnOk', text: '✅ Cumple todo: confirmar ganador', onclick: () => validar() }),
        el('button', { class: 'btn', id: 'btnNo', text: '❌ No cumple: sortear otro', onclick: () => validar() }))));
    actualizarBotones();
  } else if (s.agotado) {
    b.append(el('div', { class: 'warn', text: 'Se acabaron los participantes: ninguno cumplió los requisitos.' }));
  }

  if (s.rondas.length) {
    b.append(el('div', { class: 'hist' }, el('h4', { text: 'Historial de este sorteo' }),
      el('div', { class: 'tablewrap' }, el('table', {}, el('thead', {}, el('tr', {}, ...['Usuario', 'Resultado', 'Motivo', 'Hora'].map(t => el('th', { text: t })))),
        el('tbody', {}, ...s.rondas.map(r => el('tr', {}, el('td', { text: '@' + r.usuario }),
          el('td', { class: r.resultado === 'cumple' ? 'ok' : 'bad', text: r.resultado === 'cumple' ? '✔ Cumple' : r.resultado === 'descartado' ? '✖ Descartado' : '✖ No cumple' }),
          el('td', { text: r.motivo || '' }), el('td', { text: fmt(r.fecha) }))))))));
  }
  b.append(el('p', { class: 'foot' }, `Semilla pública: ${s.semilla} · Sorteo hecho el ${fmt(s.fecha)} entre ${s.total} participantes · `,
    el('button', { class: 'btn link', text: 'Reiniciar sorteo', onclick: reiniciar })));
}

function videoBlock(s) {
  const ocupado = S.grabando;
  return el('div', { class: 'fotoblk' },
    el('div', { class: 'foto ph', text: '🎬' }),
    el('div', { class: 'fotoinfo' },
      el('div', { class: 'q', text: 'Video para Instagram' }),
      el('small', { text: ocupado ? 'Grabando… tarda cerca de 1 minuto. No cierres el panel.' : 'Graba la cuenta regresiva, la animación y el ganador, en vertical 1080×1920 (Reels e historias). Sin audio: sumale música desde Instagram.' }),
      el('div', { class: 'row' },
        el('button', { class: 'btn gold', id: 'btnRec', text: ocupado ? '⏳ Grabando…' : (s.video ? '🔁 Volver a grabar' : '🎬 Generar video'), disabled: ocupado, onclick: grabar }),
        s.video ? el('a', { class: 'btn ghost', href: s.video, target: '_blank', rel: 'noopener', text: '▶ Ver video' }) : null,
        s.video ? el('a', { class: 'btn ghost', href: s.video, download: '', text: '⬇ Descargar' }) : null)));
}
async function grabar() {
  const b = $('btnRec'); b.disabled = true; b.textContent = '⏳ Grabando… (≈1 min)';
  S.grabando = true;
  try { await llamar('grabar'); aviso('Video listo ✔'); } catch { }
  S.grabando = false; render();
}

function pregunta(key, q, sub) {
  const mk = (val, txt, cls) => {
    const lab = el('label', { class: 'opt ' + cls + (resp[key] === val ? ' on' : '') }, el('input', { type: 'radio', name: key }), txt);
    lab.addEventListener('click', e => { e.preventDefault(); resp[key] = val; renderSorteo(S.ahora < new Date(S.config.cierre).getTime()); });
    return lab;
  };
  return [el('div', { class: 'q' }, q, el('small', { text: sub })), mk(true, 'Sí', 'si'), mk(false, 'No', 'no')];
}
function actualizarBotones() {
  const ok = $('btnOk'), no = $('btnNo'); if (!ok) return;
  const listo = resp.seguido !== null && resp.like !== null;
  ok.disabled = !(listo && resp.seguido && resp.like);
  no.disabled = !(listo && !(resp.seguido && resp.like));
}

/* ---------- acciones ---------- */
async function validar() {
  const c = S.sorteo.candidato;
  await llamar('validar', { usuario: c.usuario, seguido: resp.seguido, like: resp.like, motivo: resp.motivo });
  resp = { seguido: null, like: null, motivo: '' }; render();
}
async function publicar() {
  if (!S.sorteo.ganador.foto && !confirm('No cargaste foto de perfil. ¿Publicar igual sin foto?')) return;
  await llamar('publicar'); aviso('Ganador cargado en la página ✔'); render();
}
async function descartar() {
  const m = prompt('¿Por qué se descarta al ganador? (queda en el historial)'); if (m === null) return;
  await llamar('descartar', { motivo: m }); resp = { seguido: null, like: null, motivo: '' }; render();
}
async function reiniciar() {
  if (!confirm('¿Reiniciar el sorteo? El actual queda guardado en data/historial.')) return;
  await llamar('reiniciar', { confirmar: true }); resp = { seguido: null, like: null, motivo: '' }; render();
}
function onFoto(e, usuario) {
  const f = e.target.files[0]; if (!f) return;
  const img = new Image();
  img.onload = async () => {
    const n = 480, c = document.createElement('canvas'); c.width = c.height = n;
    const s = Math.min(img.width, img.height), sx = (img.width - s) / 2, sy = (img.height - s) / 2;
    c.getContext('2d').drawImage(img, sx, sy, s, s, 0, 0, n, n);
    try { await llamar('foto', { usuario, foto: c.toDataURL('image/jpeg', .85) }); aviso('Foto cargada ✔'); render(); } catch { }
  };
  img.onerror = () => aviso('No se pudo leer esa imagen.', true);
  img.src = URL.createObjectURL(f);
}
async function quitarFoto(usuario) { await llamar('foto', { usuario, foto: null }); render(); }
function fotoBlock(p) {
  return el('div', { class: 'fotoblk' },
    p.foto ? el('img', { class: 'foto', src: p.foto, alt: 'Foto de perfil' }) : el('div', { class: 'foto ph', text: '📷' }),
    el('div', { class: 'fotoinfo' },
      el('div', { class: 'q', text: 'Foto de perfil' }),
      el('small', { text: p.foto ? 'Cargada. Se mostrará en la página.' : 'Guardala desde su perfil de Instagram y subila acá. Se mostrará en la página.' }),
      el('div', { class: 'row' },
        el('label', { class: 'btn ghost' }, p.foto ? '🔄 Cambiar foto' : '⬆️ Subir foto', el('input', { type: 'file', accept: 'image/*', hidden: true, onchange: e => onFoto(e, p.usuario) })),
        p.foto ? el('button', { class: 'btn link', text: 'Quitar', onclick: () => quitarFoto(p.usuario) }) : null)));
}

/* ---------- init ---------- */
$('buscar').addEventListener('input', () => S && renderTabla());
$('btnAct').onclick = async () => {
  const b = $('btnAct'); b.disabled = true; b.textContent = 'Descargando…';
  try { await llamar('actualizar'); aviso('Comentarios actualizados ✔'); render(); } catch { } finally { b.disabled = false; b.textContent = '↻ Actualizar comentarios'; }
};
cargar().then(render);
setInterval(async () => { if (document.hidden) return; await cargar(); const f = document.activeElement; if (!(f && f.tagName === 'INPUT')) render(); }, 30000);
