// models/ordersModel.js
const db = require('../db');

const OrdersModel = {
  // Get all orders (optionally sorted)
  // options: { sortField?: 'id'|'user_id'|'referenceId'|'orderId'|'paymentMode'|'status', sortDir?: 'ASC'|'DESC' }
  getAll(callback, options) {
    const sortField = options && options.sortField ? options.sortField : 'id';
    const sortDir =
      options && options.sortDir && options.sortDir.toUpperCase() === 'DESC'
        ? 'DESC'
        : 'ASC';

    // Whitelist fields to avoid SQL injection in ORDER BY
    const allowedFields = new Set([
      'id',
      'user_id',
      'referenceId',
      'orderId',
      'paymentMode',
      'status'
    ]);
    const field = allowedFields.has(sortField) ? sortField : 'id';

    const sql = `
      SELECT id, user_id, referenceId, orderId, transactionId, paymentMode, status
      FROM orders
      ORDER BY ${field} ${sortDir}
    `;
    db.query(sql, callback);
  },

  // Get a single order by primary key id
  getById(id, callback) {
    const sql = `
      SELECT id, user_id, referenceId, orderId, transactionId, paymentMode, status
      FROM orders
      WHERE id = ?
    `;
    db.query(sql, [id], function (err, rows) {
      if (err) return callback(err);
      if (!rows || rows.length === 0) return callback(null, null);
      callback(null, rows[0]);
    });
  },

  // Get all orders belonging to one user
  getAllByUser(userId, callback) {
    const sql = `
      SELECT id, user_id, referenceId, orderId, transactionId, paymentMode, status
      FROM orders
      WHERE user_id = ?
      ORDER BY id DESC
    `;
    db.query(sql, [userId], callback);
  },

  // Create a new order
  // data = { user_id, referenceId, orderId, transactionId, paymentMode, status }
  create(data, callback) {
    // Generate fallback IDs if missing
    const referenceId = data.referenceId || 'REF-' + Date.now();
    const orderId = data.orderId || 'ORD-' + Math.floor(100000 + Math.random() * 900000);

    const sql = `
        INSERT INTO orders (user_id, referenceId, orderId, transactionId, paymentMode, status)
        VALUES (?, ?, ?, ?, ?, ?)
    `;

    const params = [
        data.user_id,
        referenceId,
        orderId,
        data.transactionId || null,
        data.paymentMode || null,
        data.status || 'PENDING'
    ];

    db.query(sql, params, function (err, result) {
        if (err) return callback(err);

        callback(null, {
        id: result.insertId,
        referenceId,
        orderId
        });
    });
    },

  // Update status (e.g. PENDING -> PAID / FAILED / CANCELLED)
  updateStatus(id, status, callback) {
    const sql = `
      UPDATE orders
      SET status = ?
      WHERE id = ?
    `;
    db.query(sql, [status, id], function (err, result) {
      if (err) return callback(err);
      callback(null, { affectedRows: result.affectedRows });
    });
  }
};

module.exports = OrdersModel;