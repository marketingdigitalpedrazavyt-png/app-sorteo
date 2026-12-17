// Devuelve SOLO la cantidad de participantes válidos (sin nombres), para el contador de la página.
// Necesita las variables META_TOKEN, META_API y GRAPH_VERSION en Netlify (Site settings > Environment variables).
const core = require('../../tools/lib/core');
core.loadEnv(); // en local lee .env; en Netlify las variables ya existen

const TTL = 5 * 60 * 1000;                // se consulta a Meta como máximo cada 5 minutos
let cache = { t: 0, n: null };

exports.handler = async () => {
  const now = Date.now();
  try {
    if (cache.n === null || now - cache.t > TTL) {
      const rows = await core.fetchComments();
      cache = { t: now, n: core.computeEntries(rows).entries.length };
    }
  } catch (e) {
    if (cache.n === null) return { statusCode: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, body: JSON.stringify({ ok: false }) };
  }
  return {
    statusCode: 200,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60, s-maxage=300, stale-while-revalidate=300' },
    body: JSON.stringify({ ok: true, participantes: cache.n, actualizado: new Date(cache.t).toISOString() })
  };
};
