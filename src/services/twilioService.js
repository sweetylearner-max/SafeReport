const { decrypt } = require('./encryptionService');
require('dotenv').config();

let client = null;
if (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN) {
  const twilio = require('twilio');
  client = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
}

const FROM_NUMBER = process.env.TWILIO_WHATSAPP_NUMBER || 'whatsapp:+14155238886';

async function sendMessage(encryptedPhone, message) {
  if (!client) return { success: false, error: 'Twilio not configured' };
  try {
    const plainPhone = decrypt(encryptedPhone);
    const toNumber = plainPhone.startsWith('whatsapp:') ? plainPhone : `whatsapp:${plainPhone}`;
    const result = await client.messages.create({ from: FROM_NUMBER, to: toNumber, body: message });
    return { success: true, sid: result.sid };
  } catch (error) {
    console.error('Twilio send error:', error.message);
    return { success: false, error: error.message };
  }
}

async function sendCaseId(encryptedPhone, caseId) {
  const message = `✅ Complaint filed successfully!\n\nYour Case ID: *${caseId}*\n\nSave this to track your complaint.\nYour identity is fully protected. 🔒\n\nType your Case ID anytime to check status.`;
  return sendMessage(encryptedPhone, message);
}

async function sendStatusUpdate(encryptedPhone, status, caseId) {
  const statusMessages = {
    'in-progress': `🔄 Your complaint *${caseId}* is now being investigated by police.`,
    resolved: `✅ Your complaint *${caseId}* has been resolved. Thank you for reporting!`,
    fake: `⚠️ Your complaint *${caseId}* was marked as false.`,
  };
  const message = statusMessages[status] || `📋 Status update for complaint *${caseId}*: ${status}`;
  return sendMessage(encryptedPhone, message);
}

async function sendOTP(encryptedPhone, otp) {
  const message = `🔐 Your SafeReport OTP is: *${otp}*\n\nThis OTP expires in 10 minutes.\nDo NOT share this with anyone.`;
  return sendMessage(encryptedPhone, message);
}

async function sendDirectMessage(plainPhone, message) {
  if (!client) return { success: false, error: 'Twilio not configured' };
  try {
    const toNumber = plainPhone.startsWith('whatsapp:') ? plainPhone : `whatsapp:${plainPhone}`;
    const result = await client.messages.create({ from: FROM_NUMBER, to: toNumber, body: message });
    return { success: true, sid: result.sid };
  } catch (error) {
    console.error('Twilio send error:', error.message);
    return { success: false, error: error.message };
  }
}

module.exports = { sendMessage, sendCaseId, sendStatusUpdate, sendOTP, sendDirectMessage };