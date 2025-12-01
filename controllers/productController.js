// controllers/productController.js

const Product = require('../models/product');

const productController = {
  // GET /inventory or /shopping
  list(req, res) {
    // 1. Read query params (and remember them in session)
    const sortField   = req.query.sortField   || req.session.sortField   || '';
    const sortDir     = req.query.sortDir     || req.session.sortDir     || 'ASC';
    const stockFilter = req.query.stockFilter || req.session.stockFilter || 'all';

    // Save last used options in session so they persist
    req.session.sortField   = sortField;
    req.session.sortDir     = sortDir;
    req.session.stockFilter = stockFilter;

    // Options for Product.getAll (sorting handled in SQL)
    const options = {
      sortField: sortField,
      sortDir: sortDir
      // stockFilter is **not** for SQL here, we'll filter in JS below
    };

    Product.getAll(function (err, rows) {
      if (err) {
        console.error('Error fetching products:', err);
        req.flash('error', 'Failed to load products');
        return res.redirect('/');
      }

      let products = rows || [];

      // 2. Apply stock filtering IN CODE
      if (stockFilter === 'instock') {
        // any quantity > 0
        products = products.filter(function (p) {
          return p.quantity > 0;
        });
      } else if (stockFilter === 'low') {
        // 1–5 units
        products = products.filter(function (p) {
          return p.quantity > 0 && p.quantity <= 5;
        });
      } else if (stockFilter === 'out') {
        // exactly 0
        products = products.filter(function (p) {
          return p.quantity === 0;
        });
      }
      // if 'all' → leave as-is

      // 3. Data passed to BOTH inventory.ejs and shopping.ejs
      const viewData = {
        products: products,
        user: req.session.user,
        sortField: sortField,
        sortDir: sortDir,
        stockFilter: stockFilter,
        messages: req.flash("success"),
        errors: req.flash("error")
      };

      // 4. Admin sees inventory, others see shopping
      if (req.session.user && req.session.user.role === 'admin') {
        return res.render('inventory', viewData);
      }
      return res.render('shopping', viewData);
    }, options);
  },

  // GET /product/:id
  getById(req, res) {
    const id = parseInt(req.params.id, 10);
    if (Number.isNaN(id)) {
      req.flash('error', 'Invalid product ID');
      return res.redirect('/inventory');
    }

    Product.getById(id, function (err, product) {
      if (err) {
        console.error('Error fetching product:', err);
        req.flash('error', 'Error loading product details');
        return res.redirect('/inventory');
      }
      if (!product) {
        req.flash('error', 'Product not found');
        return res.redirect('/inventory');
      }

      // Render product detail page
      res.render('product', { product, user: req.session.user });
    });
  },

  // NEW: GET /updateProduct/:id (Render update form)
  editForm(req, res) {
    const id = parseInt(req.params.id, 10);
    if (Number.isNaN(id)) {
      req.flash('error', 'Invalid product ID');
      return res.redirect('/inventory');
    }

    Product.getById(id, function (err, product) {
      if (err) {
        console.error('Error fetching product for edit:', err);
        req.flash('error', 'Error loading product for editing');
        return res.redirect('/inventory');
      }
      if (!product) {
        req.flash('error', 'Product not found');
        return res.redirect('/inventory');
      }

      // Render update form with product data
      res.render('updateProduct', { product, user: req.session.user });
    });
  },

  // POST /addProduct
  create(req, res) {
    const data = {
      productName: req.body.name,
      quantity: req.body.quantity,
      price: req.body.price,
      image: req.file ? req.file.filename : null
    };

    if (!data.productName || !data.quantity || !data.price) {
      req.flash('error', 'All fields are required.');
      return res.redirect('/addProduct');
    }

    Product.create(data, function (err) {
      if (err) {
        console.error('Error adding product:', err);
        req.flash('error', 'Failed to add product');
        return res.redirect('/inventory');
      }
      req.flash('success', 'Product added successfully');
      res.redirect('/inventory');
    });
  },

  // POST /updateProduct/:id
  update(req, res) {
    const id = parseInt(req.params.id, 10);
    const data = {
      productName: req.body.name,
      quantity: req.body.quantity,
      price: req.body.price,
      image: req.file ? req.file.filename : req.body.currentImage
    };

    Product.update(id, data, function (err, result) {
      if (err) {
        console.error('Error updating product:', err);
        req.flash('error', 'Failed to update product');
        return res.redirect('/inventory');
      }
      if (!result.affectedRows) {
        req.flash('error', 'Product not found');
        return res.redirect('/inventory');
      }
      req.flash('success', 'Product updated successfully');
      res.redirect('/inventory');
    });
  },

  // GET /deleteProduct/:id
  remove(req, res) {
    const id = parseInt(req.params.id, 10);
    Product.remove(id, function (err, result) {
      if (err) {
        console.error('Error deleting product:', err);
        req.flash('error', 'Failed to delete product');
        return res.redirect('/inventory');
      }
      if (!result.affectedRows) {
        req.flash('error', 'Product not found');
        return res.redirect('/inventory');
      }
      req.flash('success', 'Product deleted successfully');
      res.redirect('/inventory');
    });
  },

  lowStockList(req, res) {
    const threshold = 5;

    Product.getLowStock(threshold, function (err, rows) {
      if (err) {
        console.error('Error fetching low stock products:', err);
        req.flash('error', 'Failed to load low stock data');
        return res.redirect('/inventory');
      }

      res.render('lowStock', {
        user: req.session.user,
        products: rows
      });
    });
  }
};

module.exports = productController;
