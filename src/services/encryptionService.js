const crypto = require('crypto');
require('dotenv').config();

const ALGORITHM = 'aes-256-cbc';
const KEY = Buffer.from(process.env.ENCRYPTION_KEY || 'default-32-char-key-change-this!!', 'utf8').slice(0, 32);

/**
 * Encrypt a phone number using AES-256-CBC
 * @param {string} phoneNumber - Plain text phone number
 * @returns {string} - Encrypted string (iv:encrypted)
 */
function encrypt(phoneNumber) {
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv(ALGORITHM, KEY, iv);
  let encrypted = cipher.update(phoneNumber, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  return `${iv.toString('hex')}:${encrypted}`;
}

/**
 * Decrypt an encrypted phone number
 * SECURITY: This should ONLY be called from twilioService.js
 * Never expose decrypted phone in any API response
 * @param {string} encryptedPhone - Encrypted string (iv:encrypted)
 * @returns {string} - Original phone number
 */
function decrypt(encryptedPhone) {
  const [ivHex, encrypted] = encryptedPhone.split(':');
  const iv = Buffer.from(ivHex, 'hex');
  const decipher = crypto.createDecipheriv(ALGORITHM, KEY, iv);
  let decrypted = decipher.update(encrypted, 'hex', 'utf8');
  decrypted += decipher.final('utf8');
  return decrypted;
}

/**
 * Generate a random 6-digit OTP
 * @returns {string} - 6 digit OTP
 */
function generateOTP() {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

/**
 * Generate a unique Case ID
 * Format: SR-YYYYMMDD-XXXXX
 * @returns {string}
 */
function generateCaseId() {
  const date = new Date();
  const dateStr = date.toISOString().slice(0, 10).replace(/-/g, '');
  const random = Math.random().toString(36).substring(2, 7).toUpperCase();
  return `SR-${dateStr}-${random}`;
}

module.exports = { encrypt, decrypt, generateOTP, generateCaseId };
