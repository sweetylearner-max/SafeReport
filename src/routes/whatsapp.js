const express = require('express');
const router = express.Router();
const { handleWebhook } = require('../controllers/whatsappController');

// Twilio webhook - no auth needed (Twilio sends POST)
router.post('/webhook', handleWebhook);

module.exports = router;
