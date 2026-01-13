// ---------- Auth & Role Guards ----------
function checkAuthenticated(req, res, next) {
  if (req.session && req.session.user) return next();

  if (req.originalUrl.startsWith('/api/')) {
    return res.status(401).json({ error: 'Not logged in' });
  }

  req.flash('error', 'Please log in to view this resource');
  return res.redirect('/login');
}

function checkAdmin(req, res, next) {
  if (req.session && req.session.user && req.session.user.role === 'admin') return next();

  if (req.originalUrl.startsWith('/api/')) {
    return res.status(403).json({ error: 'Access denied' });
  }

  req.flash('error', 'Access denied');
  return res.redirect('/shopping');
}

module.exports = { checkAuthenticated, checkAdmin };
