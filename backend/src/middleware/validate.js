function validateBody(schema) {
  return (req, res, next) => {
    const errors = [];
    for (const [key, rule] of Object.entries(schema)) {
      const val = req.body?.[key];
      if (rule.required && (val === undefined || val === null || val === '')) {
        errors.push(`${key} is required`);
        continue;
      }
      if (val !== undefined && val !== null && rule.type && typeof val !== rule.type) {
        errors.push(`${key} must be ${rule.type}`);
      }
    }
    if (errors.length) return res.status(400).json({ ok: false, error: 'VALIDATION', details: errors });
    next();
  };
}

function withParams(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

module.exports = { validateBody, withParams };
