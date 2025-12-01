// models/userModel.js
const db = require('../db');

const UserModel = {
  // Get all users (optional simple sorting)
  // options: { sortField?: 'id'|'username'|'email'|'role', sortDir?: 'ASC'|'DESC' }
  getAll(callback, options) {
    const sortField = options && options.sortField ? options.sortField : 'id';
    const sortDir =
      options && options.sortDir && options.sortDir.toUpperCase() === 'DESC'
        ? 'DESC'
        : 'ASC';

    // Whitelist to avoid SQL injection in ORDER BY
    const allowedFields = new Set(['id', 'username', 'email', 'role']);
    const field = allowedFields.has(sortField) ? sortField : 'id';

    const sql = `
      SELECT id, username, email, password, address, contact, role
      FROM users
      ORDER BY ${field} ${sortDir}
    `;
    db.query(sql, callback);
  },

  // Get one user by ID
  getById(id, callback) {
    const sql = `
      SELECT id, username, email, password, address, contact, role
      FROM users
      WHERE id = ?
    `;
    db.query(sql, [id], (err, rows) => {
      if (err) return callback(err);
      if (!rows || rows.length === 0) return callback(null, null);
      callback(null, rows[0]);
    });
  },

  setTwoFASecret: function (userId, secret, callback) {
    const sql = 'UPDATE users SET twofa_secret = ?, twofa_enabled = 1 WHERE id = ?';
    db.query(sql, [secret, userId], callback);
  },

  disableTwoFA(userId, callback) {
    const sql = `UPDATE users SET twofa_enabled = 0, twofa_secret = NULL WHERE id = ?`;
    db.query(sql, [userId], callback);
  },

  updateRole: function (id, role, callback) {
    const sql = 'UPDATE users SET role = ? WHERE id = ?';
    db.query(sql, [role, id], callback);
  },

  deleteById: function (id, callback) {
    const sql = 'DELETE FROM users WHERE id = ?';
    db.query(sql, [id], callback);
  }
};

module.exports = UserModel;
