function errorHandler(err, req, res, _next) {
  const msg = err?.message || String(err);
  const status = /not found|does not exist/i.test(msg) ? 404
    : /invalid|rejected|required|VALIDATION/i.test(msg) ? 400
    : /not allowed|conflict|invalid.*transition|already|quarantin/i.test(msg) ? 409
    : 500;
  if (status >= 500) console.error('[nexus]', err && err.stack ? err.stack : err);
  res.status(status).json({ ok: false, error: msg, stack: process.env.NODE_ENV === 'development' ? err?.stack : undefined });
}

module.exports = errorHandler;
