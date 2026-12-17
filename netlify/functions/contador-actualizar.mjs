// Tarea programada: cada 5 minutos cuenta los participantes válidos y guarda el número en Netlify Blobs.
// Casi siempre baja solo los comentarios nuevos; cada 30 minutos hace una descarga completa para corregir diferencias.
import { getStore } from '@netlify/blobs';
import core from '../../tools/lib/core.js';

export default async () => {
  const store = getStore('sorteo');
  const prev = await store.get('contador', { type: 'json' });
  const full = !prev || Date.now() - prev.fullAt > 30 * 60 * 1000;

  let rows, fullAt;
  if (full) {
    rows = await core.fetchNewComments(new Set());
    fullAt = Date.now();
  } else {
    const fresh = await core.fetchNewComments(new Set(prev.rows.map(r => r.id)));
    rows = [...fresh, ...prev.rows];
    fullAt = prev.fullAt;
  }
  const participantes = core.computeEntries(rows).entries.length;
  await store.setJSON('contador', { rows, participantes, actualizado: new Date().toISOString(), fullAt });
  return new Response(`ok ${participantes}`);
};

export const config = { schedule: '*/5 * * * *' };
