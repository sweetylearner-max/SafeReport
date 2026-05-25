const pool = require('../config/db');
const { encrypt, generateOTP, generateCaseId } = require('../services/encryptionService');
const { findNearestStation, getAddressFromCoords } = require('../services/mapsService');
const { calculateScore } = require('../services/credibilityService');
const { sendDirectMessage, sendCaseId } = require('../services/twilioService');
const { uploadFromTwilioUrl } = require('../services/cloudinaryService');

// In-memory session store (use Redis in production)
const sessions = new Map();

// Session steps
const STEPS = {
  WELCOME: 'welcome',
  SELECT_TYPE: 'select_type',
  LOCATION: 'location',
  DESCRIPTION: 'description',
  EVIDENCE: 'evidence',
  OTP_VERIFY: 'otp_verify',
  CONFIRM: 'confirm',
  DONE: 'done',
};

const COMPLAINT_TYPES = {
  '1': 'Theft',
  '2': 'Harassment',
  '3': 'Bribery/Corruption',
  '4': 'Domestic Violence',
  '5': 'Other',
};

/**
 * Main WhatsApp webhook handler
 * POST /api/whatsapp/webhook
 */
async function handleWebhook(req, res) {
  // Respond to Twilio immediately (required within 5 seconds)
  res.status(200).send('<?xml version="1.0" encoding="UTF-8"?><Response></Response>');

  try {
    const {
      From: fromNumber,
      Body: messageBody,
      MediaUrl0: mediaUrl,
      MediaContentType0: mediaContentType,
      Latitude: latitude,
      Longitude: longitude,
    } = req.body;

    if (!fromNumber) return;

    const userPhone = fromNumber; // e.g., "whatsapp:+919876543210"
    const message = (messageBody || '').trim();

    // Process message asynchronously
    await processMessage(userPhone, message, {
      mediaUrl,
      mediaContentType,
      latitude: latitude ? parseFloat(latitude) : null,
      longitude: longitude ? parseFloat(longitude) : null,
    });
  } catch (error) {
    console.error('Webhook error:', error);
  }
}

async function processMessage(userPhone, message, extras = {}) {
  let session = sessions.get(userPhone);

  // New session or restart
  if (!session || message.toLowerCase() === 'hi' || message.toLowerCase() === 'hello' || message === 'restart') {
    session = { step: STEPS.SELECT_TYPE };
    sessions.set(userPhone, session);

    await sendDirectMessage(
      userPhone,
      `🛡️ *Welcome to SafeReport*\n\nYour complaint will be filed *anonymously*. Your identity is protected with military-grade encryption.\n\n` +
      `Select complaint type:\n\n` +
      `1️⃣ Theft\n` +
      `2️⃣ Harassment\n` +
      `3️⃣ Bribery/Corruption\n` +
      `4️⃣ Domestic Violence\n` +
      `5️⃣ Other\n\n` +
      `Reply with a number (1-5):`
    );
    return;
  }

  // Handle each step
  switch (session.step) {
    case STEPS.SELECT_TYPE:
      await handleTypeSelection(userPhone, message, session);
      break;

    case STEPS.LOCATION:
      await handleLocation(userPhone, message, extras, session);
      break;

    case STEPS.DESCRIPTION:
      await handleDescription(userPhone, message, session);
      break;

    case STEPS.EVIDENCE:
      await handleEvidence(userPhone, message, extras, session);
      break;

    case STEPS.OTP_VERIFY:
      await handleOTPVerification(userPhone, message, session);
      break;

    case STEPS.CONFIRM:
      await handleConfirmation(userPhone, message, session);
      break;

    default:
      // Session complete - check case status or restart
      await handlePostCompletion(userPhone, message, session);
  }
}

async function handleTypeSelection(userPhone, message, session) {
  const complaintType = COMPLAINT_TYPES[message];

  if (!complaintType) {
    await sendDirectMessage(
      userPhone,
      `❌ Invalid choice. Please reply with a number between 1-5:\n\n` +
      `1️⃣ Theft\n2️⃣ Harassment\n3️⃣ Bribery/Corruption\n4️⃣ Domestic Violence\n5️⃣ Other`
    );
    return;
  }

  session.complaintType = complaintType;
  session.step = STEPS.LOCATION;
  sessions.set(userPhone, session);

  await sendDirectMessage(
    userPhone,
    `📍 *Please share your live location*\n\nThis helps us route your complaint to the nearest police station.\n\n` +
    `In WhatsApp: Tap the attachment 📎 icon → Location → Share Live Location`
  );
}

async function handleLocation(userPhone, message, extras, session) {
  const { latitude, longitude } = extras;

  if (!latitude || !longitude) {
    await sendDirectMessage(
      userPhone,
      `📍 We didn't receive your location.\n\nPlease share your location via WhatsApp:\n` +
      `Tap 📎 → Location → Share Live Location\n\n` +
      `Or type your address and we'll do our best.`
    );

    // If they typed an address, use it as text location
    if (message && message.length > 5) {
      session.locationText = message;
      session.step = STEPS.DESCRIPTION;
      sessions.set(userPhone, session);
      await sendDirectMessage(userPhone, `📝 *Please describe what happened:*\n\n(Minimum 20 characters for credibility)`);
    }
    return;
  }

  session.locationLat = latitude;
  session.locationLng = longitude;
  session.step = STEPS.DESCRIPTION;
  sessions.set(userPhone, session);

  await sendDirectMessage(
    userPhone,
    `✅ Location received!\n\n📝 *Please describe what happened:*\n\n(Be as detailed as possible for faster action)`
  );
}

async function handleDescription(userPhone, message, session) {
  if (message.length < 10) {
    await sendDirectMessage(userPhone, `⚠️ Description is too short. Please provide more details about the incident:`);
    return;
  }

  session.description = message;
  session.step = STEPS.EVIDENCE;
  sessions.set(userPhone, session);

  await sendDirectMessage(
    userPhone,
    `📸 *Attach photo or video evidence* (if available)\n\nEvidence significantly increases the credibility of your complaint.\n\nOr type *SKIP* to continue without evidence.`
  );
}

async function handleEvidence(userPhone, message, extras, session) {
  const { mediaUrl, mediaContentType } = extras;

  if (mediaUrl) {
    // Upload to Cloudinary
    try {
      const uploadResult = await uploadFromTwilioUrl(mediaUrl, mediaContentType);
      if (uploadResult.success) {
        session.evidenceUrl = uploadResult.url;
        session.evidenceType = uploadResult.type;
      }
    } catch (err) {
      console.error('Evidence upload failed:', err);
    }
  }

  // Skip or continue after evidence
  session.step = STEPS.OTP_VERIFY;
  sessions.set(userPhone, session);

  // Generate and store OTP
  const otp = generateOTP();
  const encryptedPhone = encrypt(userPhone);
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

  try {
    await pool.query(
      `INSERT INTO otp_store (encrypted_phone, otp, expires_at) VALUES ($1, $2, $3)`,
      [encryptedPhone, otp, expiresAt]
    );
  } catch (err) {
    console.error('OTP store error:', err);
  }

  session.otpEncryptedPhone = encryptedPhone;
  sessions.set(userPhone, session);

  await sendDirectMessage(
    userPhone,
    `🔐 *Verification Required*\n\nWe've sent an OTP to verify your identity (kept encrypted).\n\n` +
    `Your OTP: *${otp}*\n\n` +
    `(In production, OTP would be sent via SMS)\n\n` +
    `Enter the 6-digit OTP:`
  );
}

async function handleOTPVerification(userPhone, message, session) {
  const encryptedPhone = session.otpEncryptedPhone;

  if (!encryptedPhone) {
    session.step = STEPS.SELECT_TYPE;
    sessions.set(userPhone, session);
    return;
  }

  try {
    const otpResult = await pool.query(
      `SELECT * FROM otp_store 
       WHERE encrypted_phone = $1 AND otp = $2 AND used = FALSE AND expires_at > NOW()
       ORDER BY id DESC LIMIT 1`,
      [encryptedPhone, message.trim()]
    );

    if (otpResult.rows.length === 0) {
      await sendDirectMessage(userPhone, `❌ Invalid or expired OTP. Please try again:`);
      return;
    }

    // Mark OTP as used
    await pool.query(`UPDATE otp_store SET used = TRUE WHERE id = $1`, [otpResult.rows[0].id]);

    // Mark user as verified
    await pool.query(
      `INSERT INTO users (encrypted_phone, otp_verified) VALUES ($1, TRUE)
       ON CONFLICT (encrypted_phone) DO UPDATE SET otp_verified = TRUE`,
      [encryptedPhone]
    );

    session.step = STEPS.CONFIRM;
    sessions.set(userPhone, session);

    await sendDirectMessage(
      userPhone,
      `✅ *OTP Verified!*\n\n` +
      `⚠️ *IMPORTANT WARNING*\n\n` +
      `Filing a false complaint is a criminal offense under *IPC Section 182* and can result in imprisonment up to 6 months and/or fine.\n\n` +
      `Type *CONFIRM* to submit your complaint\nType *CANCEL* to abort`
    );
  } catch (err) {
    console.error('OTP verification error:', err);
    await sendDirectMessage(userPhone, `❌ Verification failed. Please try again.`);
  }
}

async function handleConfirmation(userPhone, message, session) {
  if (message.toUpperCase() === 'CANCEL') {
    sessions.delete(userPhone);
    await sendDirectMessage(userPhone, `❌ Complaint cancelled. Type *Hi* to start a new complaint.`);
    return;
  }

  if (message.toUpperCase() !== 'CONFIRM') {
    await sendDirectMessage(userPhone, `Type *CONFIRM* to submit or *CANCEL* to abort:`);
    return;
  }

  // Submit the complaint
  try {
    const encryptedPhone = encrypt(userPhone);

    // Get user from DB
    const userResult = await pool.query(
      `SELECT id, is_blocked, fake_count FROM users WHERE encrypted_phone = $1`,
      [encryptedPhone]
    );

    const user = userResult.rows[0];

    if (user && user.is_blocked) {
      await sendDirectMessage(
        userPhone,
        `⛔ Your account has been blocked due to multiple false complaints. Contact your nearest police station for further information.`
      );
      sessions.delete(userPhone);
      return;
    }

    // Find nearest station
    let stationId = null;
    let address = session.locationText || null;

    if (session.locationLat && session.locationLng) {
      const station = await findNearestStation(session.locationLat, session.locationLng);
      if (station) stationId = station.id;
      address = await getAddressFromCoords(session.locationLat, session.locationLng);
    } else {
      // Use any station as fallback
      const fallback = await pool.query('SELECT id FROM police_stations LIMIT 1');
      if (fallback.rows[0]) stationId = fallback.rows[0].id;
    }

    // Calculate credibility score
    const { score, isFlagged } = await calculateScore({
      description: session.description,
      locationLat: session.locationLat,
      locationLng: session.locationLng,
      evidenceUrl: session.evidenceUrl,
      userId: user ? user.id : null,
    });

    const caseId = generateCaseId();

    // Insert complaint - encrypted_phone is NEVER stored in complaints table directly
    await pool.query(
      `INSERT INTO complaints 
        (case_id, user_id, type, description, location_lat, location_lng, address, evidence_url, evidence_type, credibility_score, status, station_id, is_flagged)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'new', $11, $12)`,
      [
        caseId,
        user ? user.id : null,
        session.complaintType,
        session.description,
        session.locationLat || null,
        session.locationLng || null,
        address,
        session.evidenceUrl || null,
        session.evidenceType || null,
        score,
        stationId,
        isFlagged,
      ]
    );

    session.step = STEPS.DONE;
    session.caseId = caseId;
    sessions.set(userPhone, session);

    const flagMessage = isFlagged ? '\n\n⚠️ Note: Low credibility score detected. Please ensure your complaint is genuine.' : '';

    await sendDirectMessage(
      userPhone,
      `✅ *Complaint Filed Successfully!*\n\n` +
      `📋 Your Case ID: *${caseId}*\n\n` +
      `Save this Case ID to track your complaint status.\n\n` +
      `🔒 Your identity is fully protected and encrypted.\n` +
      `The nearest police station has been notified.` +
      flagMessage +
      `\n\nType your Case ID anytime to check status.`
    );
  } catch (err) {
    console.error('Complaint submission error:', err);
    await sendDirectMessage(userPhone, `❌ Failed to submit complaint. Please try again by typing *Hi*.`);
  }
}

async function handlePostCompletion(userPhone, message, session) {
  // Check if they're asking about a case
  if (message.startsWith('SR-')) {
    try {
      const result = await pool.query(
        `SELECT case_id, type, status, created_at FROM complaints WHERE case_id = $1`,
        [message.trim()]
      );

      if (result.rows[0]) {
        const c = result.rows[0];
        await sendDirectMessage(
          userPhone,
          `📋 *Case Status Update*\n\n` +
          `Case ID: ${c.case_id}\n` +
          `Type: ${c.type}\n` +
          `Status: ${c.status.toUpperCase()}\n` +
          `Filed: ${new Date(c.created_at).toLocaleDateString('en-IN')}`
        );
      } else {
        await sendDirectMessage(userPhone, `❌ Case ID not found. Please check and try again.`);
      }
    } catch (err) {
      console.error('Case lookup error:', err);
    }
    return;
  }

  await sendDirectMessage(
    userPhone,
    `Your complaint has been submitted. Type *Hi* to file a new complaint or enter your Case ID to check status.`
  );
}

module.exports = { handleWebhook };
