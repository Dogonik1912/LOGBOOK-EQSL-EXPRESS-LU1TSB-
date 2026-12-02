const SITE = "https://logbook-eqsl-express-lu-1-tsb.vercel.app";
const IMAGE = "https://dmmcy0pwk6bqi.cloudfront.net/a854bc6b19c03448193dd3cc0f540d81ea646fde";

module.exports = function handler(_req, res) {
  const title = "LOGBOOK FT8 BRIDGE";
  const description = "Conectá JTDX con LOGBOOK eQSL EXPRESS. Seguí la guía paso a paso para configurar y sincronizar tus contactos FT8.";
  const page = SITE + "/ft8-bridge";
  const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"
  }[ch]));
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400");
  res.status(200).send(`<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title><meta name="description" content="${escapeHtml(description)}">
<link rel="canonical" href="${page}">
<meta property="og:type" content="website"><meta property="og:url" content="${page}">
<meta property="og:title" content="${escapeHtml(title)}"><meta property="og:description" content="${escapeHtml(description)}">
<meta property="og:image" content="${IMAGE}"><meta property="og:image:secure_url" content="${IMAGE}">
<meta property="og:image:type" content="image/jpeg"><meta property="og:image:alt" content="LogBook FT8 Bridge: Conexión de Radio Digital">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${escapeHtml(title)}">
<meta name="twitter:description" content="${escapeHtml(description)}"><meta name="twitter:image" content="${IMAGE}">
</head><body><p><a href="${page}">Abrir LOGBOOK FT8 BRIDGE</a></p></body></html>`);
};