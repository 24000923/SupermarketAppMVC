// app.js
// MVC app wiring: controllers handle all DB logic; app.js only defines routes & middleware.
const express = require('express');
const session = require('express-session');
const flash = require('connect-flash');
const multer = require('multer');
const path = require('path');
const { checkAuthenticated, checkAdmin } = require('./middleware');
const axios = require("axios");


require('dotenv').config();


const app = express();

// Controllers
const productController = require('./controllers/productController');   // ensure filename matches
const userController = require('./controllers/userController');
const cartController = require('./controllers/cartController');
const orderController = require('./controllers/orderController');

// ---------- App & Middleware ----------
app.set('view engine', 'ejs');
app.use(express.static('public'));
app.use(express.urlencoded({ extended: false }));
app.use(express.json());

app.use(session({
  secret: 'secret',
  resave: false,
  saveUninitialized: true,
  cookie: { maxAge: 1000 * 60 * 60 * 24 * 7 } // 1 week
}));
app.use(flash());

// Multer (file uploads)
const storage = multer.diskStorage({
  destination: function (req, file, cb) { cb(null, path.join('public', 'images')); },
  filename: function (req, file, cb) { cb(null, file.originalname); }
});
const upload = multer({ storage });

// ---------- Basic ----------
app.get('/', function (req, res) {
  res.render('index', { user: req.session.user });
});

// ---------- Auth ----------
app.get('/login', function (req, res) {
  res.render('login', {
    user: req.session.user || null,   
    messages: req.flash('success'),
    errors: req.flash('error')
  });
});

app.post('/login', userController.login);

app.get('/register', function (req, res) {
  res.render('register', {
    user: req.session.user || null,   
    messages: req.flash('error'),
    formData: req.flash('formData')[0]
  });
});

app.post('/register', userController.register);   // must exist

app.get('/logout', userController.logout);

// ---------- 2FA routes ----------
app.get('/enable-2fa', checkAuthenticated, userController.enable2FA);
app.post('/enable-2fa', checkAuthenticated, userController.verifyEnable2FA);

app.get('/2fa', userController.twoFAPage);
app.post('/2fa', userController.verify2FA);

// ---------- Product Routes (Controller handles views/redirects) ----------
// Admin inventory list
app.get('/inventory', checkAuthenticated, checkAdmin, productController.list);

// Shopping list
app.get('/shopping', checkAuthenticated, productController.list);

// Product detail page
app.get('/product/:id', checkAuthenticated, productController.getById);

// Show add form
app.get('/addProduct', checkAuthenticated, checkAdmin, function (req, res) {
  res.render('addProduct', { user: req.session.user });
});

// Create (with upload)
app.post('/addProduct', checkAuthenticated, checkAdmin, upload.single('image'), productController.create);

// Show update form (controller will fetch and render product)
app.get('/updateProduct/:id', checkAuthenticated, checkAdmin, productController.editForm);

// Update (with upload)
app.post('/updateProduct/:id', checkAuthenticated, checkAdmin, upload.single('image'), productController.update);

// Delete
app.get('/deleteProduct/:id', checkAuthenticated, checkAdmin, productController.remove);

// Low stock list
app.get('/low-stock', checkAuthenticated, checkAdmin, productController.lowStockList);

// ---------- Users (examples; controller may render or return JSON) ----------
app.get('/users', checkAuthenticated, checkAdmin, userController.list);
app.get('/users/:id', checkAuthenticated, checkAdmin, userController.getById);

// Update role
app.post('/users/:id/role', checkAuthenticated, checkAdmin, userController.updateUserRole);

// Delete user
app.post('/users/:id/delete', checkAuthenticated, checkAdmin, userController.deleteUser);

// ---------- Cart Routes ----------
app.get('/cart', checkAuthenticated, cartController.viewCart);
app.post('/add-to-cart/:id', checkAuthenticated, cartController.addToCart);
app.post('/cart/remove/:id', checkAuthenticated, cartController.removeItem);
app.post('/cart/clear', checkAuthenticated, cartController.clearCart);

// update quantity in cart
app.post('/cart/update/:id', checkAuthenticated, cartController.updateQuantity);

// ---------- Checkout Routes (handled by cartController) ----------
app.get('/checkout', checkAuthenticated, cartController.checkoutPage);
app.post('/checkout', checkAuthenticated, cartController.placeOrder);

// ---------- PayPal Routes ----------
app.get('/paypal/success', checkAuthenticated, cartController.paypalSuccess);
app.get('/paypal/cancel', checkAuthenticated, cartController.paypalCancel);
app.post('/api/paypal/create-order', checkAuthenticated, cartController.paypalCreateOrder);
app.post('/api/paypal/capture-order', checkAuthenticated, cartController.paypalCaptureOrder);

// ---------- NETS Routes ----------
app.get('/netsQr', checkAuthenticated, cartController.netsQrPage);
app.get('/nets/status', checkAuthenticated, cartController.netsCheckStatus);
app.post('/netsTxnSuccessStatus', checkAuthenticated, cartController.netsConfirmPayment);
app.get('/netsTxnFailStatus', checkAuthenticated, cartController.netsFailPage);

// ---------- Stripe Routes ----------
app.post("/api/stripe/create-checkout-session", checkAuthenticated, cartController.stripeCreateCheckoutSession);
app.get("/stripe/success", checkAuthenticated, cartController.stripeSuccess);
app.get("/stripe/cancel", checkAuthenticated, cartController.stripeCancel);

// ---------- Order Routes ----------
app.get('/orders', checkAuthenticated, orderController.listMyOrders);
app.get('/orders/:id', checkAuthenticated, orderController.viewOrderDetails);
app.post('/orders/:id/cancel', checkAuthenticated, orderController.cancelOrder);

// ---------- Server ----------
const PORT = process.env.PORT || 3000;
app.listen(PORT, function () {
  console.log('Server running on port ' + PORT);
});
