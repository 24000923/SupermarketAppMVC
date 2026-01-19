const axios = require("axios");

// NETS endpoint (sandbox)
const NETS_QR_REQUEST_URL =
  "https://sandbox.nets.openapipaas.com/api/v1/common/payments/nets-qr/request";
const NETS_QR_QUERY_URL =
  "https://sandbox.nets.openapipaas.com/api/v1/common/payments/nets-qr/query";

/**
 * Safely read courseInitId from ../course_init_id.js (must use module.exports)
 * Expected shape: module.exports = { courseInitId: "..." }
 */
function getCourseInitIdParam() {
  try {
    const mod = require("../course_init_id");
    return mod && mod.courseInitId ? String(mod.courseInitId) : "";
  } catch (e) {
    return "";
  }
}

/**
 * Common headers for NETS calls.
 * Merchant = OpenAPIPass sandbox credentials (PROJECT_ID + API_KEY); no app-side merchant object/table.
 */
function getNetsHeaders() {
  const apiKey = process.env.API_KEY;
  const projectId = process.env.PROJECT_ID;

  if (!apiKey || !projectId) {
    console.error("Missing env:", {
      API_KEY: apiKey,
      PROJECT_ID: projectId
    });
    throw new Error("API_KEY / PROJECT_ID not set (check .env + dotenv).");
  }

  return {
    "Content-Type": "application/json",   // ✅ REQUIRED
    "api-key": apiKey,
    "project-id": projectId
  };
}


/**
 * Start a NETS QR transaction and return the useful QR payload.
 * @param {Object} netsPayload - { txn_id, amt_in_dollars, notify_mobile }
 * @returns {Promise<Object>} - qrData (usually contains qr_code, txn_retrieval_ref, response_code, txn_status, etc.)
 */
function initTransaction(netsPayload) {
  let headers;

  try {
    headers = getNetsHeaders();
  } catch (e) {
    return Promise.reject(e);
  }

  return axios
    .post(NETS_QR_REQUEST_URL, netsPayload, { headers: headers })
    .then(function (response) {
      // NETS format (as you used): response.data.result.data
      const qrData =
        response &&
        response.data &&
        response.data.result &&
        response.data.result.data;

      return qrData;
    });
}

function mapNetsStatus(qrData) {
  if (!qrData) return "PENDING";

  function byString(value) {
    if (value == null) return null;
    var v = String(value).toUpperCase();
    if (v === "SUCCESS" || v === "COMPLETED" || v === "S") return "SUCCESS";
    if (v === "FAIL" || v === "FAILED" || v === "F" || v === "REJECTED" || v === "DECLINED" || v === "CANCELLED" || v === "CANCELED") {
      return "FAIL";
    }
    if (v === "PENDING" || v === "IN_PROGRESS" || v === "PROCESSING") return "PENDING";
    return null;
  }

  var fromDesc =
    byString(qrData.payment_status) ||
    byString(qrData.txn_status_desc) ||
    byString(qrData.txn_status);

  if (fromDesc) return fromDesc;

  var txnStatusNum = Number(qrData.txn_status);
  if (!Number.isNaN(txnStatusNum)) {
    if (txnStatusNum === 0) return "PENDING";
    if (txnStatusNum === 1) return "SUCCESS";
    if (txnStatusNum >= 2) return "FAIL";
  }

  if (qrData.response_code && String(qrData.response_code) !== "00") {
    return "FAIL";
  }

  return "PENDING";
}

function queryStatus(txnRetrievalRef) {
  var headers;

  try {
    headers = getNetsHeaders();
  } catch (e) {
    return Promise.reject(e);
  }

  return axios
    .post(NETS_QR_QUERY_URL, { txn_retrieval_ref: txnRetrievalRef }, { headers: headers })
    .then(function (response) {
      var qrData =
        response &&
        response.data &&
        response.data.result &&
        response.data.result.data;

      return {
        status: mapNetsStatus(qrData),
        raw: qrData
      };
    });
}

/**
 * Express handler version: reads cartTotal from req.body and renders pages.
 * Expects body param: cartTotal
 */
async function generateQrCode(req, res) {
  try {
    const cartTotalRaw = req.body.cartTotal;
    const cartTotal = Number(cartTotalRaw);

    if (!cartTotal || cartTotal <= 0) {
      return res.render("netsQrFail", {
        title: "Error",
        responseCode: "N.A.",
        instructions: "",
        errorMsg: "Invalid cart total."
      });
    }

    const txnId = "sandbox_nets|m|" + Date.now();

    const requestBody = {
      txn_id: txnId,
      amt_in_dollars: Number(cartTotal.toFixed(2)),
      notify_mobile: 0
    };

    // Reuse initTransaction for consistency
    const qrData = await initTransaction(requestBody);

    if (!qrData) {
      return res.render("netsQrFail", {
        title: "Error",
        responseCode: "N.A.",
        instructions: "",
        errorMsg: "Unexpected NETS response format."
      });
    }

    // Success shape you were checking for
    if (qrData.response_code === "00" && qrData.txn_status === 1 && qrData.qr_code) {
      const txnRetrievalRef = qrData.txn_retrieval_ref;
      const courseInitId = getCourseInitIdParam();

      return res.render("netsQr", {
        title: "Scan to Pay",
        total: cartTotal.toFixed(2),
        qrCodeUrl: "data:image/png;base64," + qrData.qr_code,
        txnRetrievalRef: txnRetrievalRef,
        courseInitId: courseInitId

        // If you want debugging, add:
        // fullNetsResponse: qrData
      });
    }

    // Failed response (NETS may return messages differently; keep your pattern)
    const errorMsg = qrData.error_message || "Transaction failed. Please try again.";
    return res.render("netsQrFail", {
      title: "Error",
      responseCode: qrData.response_code || "N.A.",
      instructions: qrData.instruction || "",
      errorMsg: errorMsg
    });
  } catch (error) {
    // Print the most useful error (axios provides error.response.data)
    console.error(
      "Error in generateQrCode:",
      error && error.response ? error.response.data : error
    );

    // Redirect to your fail status page
    return res.redirect("/netsTxnFailStatus"); // or "/checkout"
  }
}

module.exports = {
  initTransaction,
  generateQrCode,
  queryStatus
};