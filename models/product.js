// models/productModel.js
// Function-based Product model (MVC) using callbacks and a shared MySQL connection.
//
// Expects a MySQL connection exported from ../db, e.g.:
//   const mysql = require('mysql2');
//   const connection = mysql.createConnection({ /* ... */ });
//   module.exports = connection;

const db = require('../db');

const ProductModel = {
  // Get all products (optionally with simple sorting)
  getAll(callback, options) {
    const sortField = options && options.sortField ? options.sortField : 'id';
    const sortDir = options && options.sortDir && options.sortDir.toUpperCase() === 'DESC' ? 'DESC' : 'ASC';

    // Whitelist fields to avoid SQL injection in ORDER BY
    const allowedFields = new Set(['id', 'productName', 'quantity', 'price']);
    const field = allowedFields.has(sortField) ? sortField : 'id';

    const sql = `SELECT id, productName, quantity, price, image FROM products ORDER BY ${field} ${sortDir}`;
    db.query(sql, callback);
  },

  // Get one product by ID
  getById(id, callback) {
    const sql = 'SELECT id, productName, quantity, price, image FROM products WHERE id = ?';
    db.query(sql, [id], (err, rows) => {
      if (err) return callback(err);
      if (!rows || rows.length === 0) return callback(null, null);
      callback(null, rows[0]);
    });
  },

  // Add a new product
  // data: { productName, quantity, price, image }
  create(data, callback) {
    const sql = `
      INSERT INTO products (productName, quantity, price, image)
      VALUES (?, ?, ?, ?)
    `;
    const params = [
      data.productName,
      data.quantity,
      data.price,
      data.image || null
    ];
    db.query(sql, params, (err, result) => {
      if (err) return callback(err);
      // Return the inserted product ID
      callback(null, { id: result.insertId });
    });
  },

  // Update an existing product
  // data: { productName, quantity, price, image }
  update(id, data, callback) {
    const sql = `
      UPDATE products
      SET productName = ?, quantity = ?, price = ?, image = ?
      WHERE id = ?
    `;
    const params = [
      data.productName,
      data.quantity,
      data.price,
      data.image || null,
      id
    ];
    db.query(sql, params, (err, result) => {
      if (err) return callback(err);
      // result.affectedRows can indicate success
      callback(null, { affectedRows: result.affectedRows });
    });
  },

  // Delete a product by ID
  remove(id, callback) {
    const sql = 'DELETE FROM products WHERE id = ?';
    db.query(sql, [id], (err, result) => {
      if (err) return callback(err);
      callback(null, { affectedRows: result.affectedRows });
    });
  },

  // Decrease stock safely
  decreaseStock(id, quantity, callback) {
    const sql = `
      UPDATE products
      SET quantity = quantity - ?
      WHERE id = ? AND quantity >= ?
    `;
    db.query(sql, [quantity, id, quantity], function (err, result) {
      if (err) return callback(err);
      callback(null, { affectedRows: result.affectedRows });
    });
  },

  // Increase stock (used for order cancellation / refunds)
  increaseStock(id, quantity, callback) {
    const sql = `
      UPDATE products
      SET quantity = quantity + ?
      WHERE id = ?
    `;

    db.query(sql, [quantity, id], function (err, result) {
      if (err) return callback(err);
      callback(null, { affectedRows: result.affectedRows });
    });
  },

  getLowStock(threshold, callback) {
    const sql = 'SELECT id, productName, quantity, price FROM products WHERE quantity <= ?';
    db.query(sql, [threshold], callback);
  }
};

module.exports = ProductModel;
