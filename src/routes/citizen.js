const express = require('express');
const router = express.Router();
const multer = require('multer');
const pool = require('../config/db');
const { encrypt, generateOTP, generateCaseId } = require('../services/encryptionService');
const { findNearestStation, getAddressFromCoords } = require('../services/mapsService');
const { calculateScore } = require('../services/credibilityService');
const { uploadFromTwilioUrl } = require('../services/cloudinaryService');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } });

// POST /api/citizen/otp/send
router.post('/otp/send', async (req, res) => {
  const { phone } = req.body;
  if (!phone) return res.status(400).json({ error: 'Phone required' });

  try {
    const otp = generateOTP();
    const encryptedPhone = encrypt(`+91${phone}`);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await pool.query(
      'INSERT INTO otp_store (encrypted_phone, otp, expires_at) VALUES ($1, $2, $3)',
      [encryptedPhone, otp, expiresAt]
    );

    // In production: send OTP via SMS (Twilio SMS or MSG91)
    // For demo: just return success (OTP logged in console)
    console.log(`OTP for ${phone}: ${otp}`);

    res.json({ success: true, message: 'OTP sent' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to send OTP' });
  }
});

// POST /api/citizen/otp/verify
router.post('/otp/verify', async (req, res) => {
  const { phone, otp } = req.body;
  if (!phone || !otp) return res.status(400).json({ error: 'Phone and OTP required' });

  try {
    const encryptedPhone = encrypt(`+91${phone}`);

    const result = await pool.query(
      `SELECT * FROM otp_store
       WHERE encrypted_phone = $1 AND otp = $2 AND used = FALSE AND expires_at > NOW()
       ORDER BY id DESC LIMIT 1`,
      [encryptedPhone, otp]
    );

    if (result.rows.length === 0) {
      return res.status(400).json({ error: 'Invalid or expired OTP' });
    }

    await pool.query('UPDATE otp_store SET used = TRUE WHERE id = $1', [result.rows[0].id]);

    // Upsert user
    await pool.query(
      `INSERT INTO users (encrypted_phone, otp_verified)
       VALUES ($1, TRUE)
       ON CONFLICT (encrypted_phone) DO UPDATE SET otp_verified = TRUE`,
      [encryptedPhone]
    );

    res.json({ success: true, verified: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Verification failed' });
  }
});

// POST /api/citizen/complaint
router.post('/complaint', upload.single('evidence'), async (req, res) => {
  const { type, description, locationLat, locationLng, address, phone } = req.body;

  if (!type || !phone) {
    return res.status(400).json({ error: 'Type and phone are required' });
  }

  try {
    const encryptedPhone = encrypt(`+91${phone}`);

    // Get user
    const userResult = await pool.query(
      'SELECT id, is_blocked, fake_count FROM users WHERE encrypted_phone = $1',
      [encryptedPhone]
    );
    const user = userResult.rows[0];

    if (user?.is_blocked) {
      return res.status(403).json({ error: 'Account blocked due to multiple false complaints' });
    }

    // Upload evidence if provided
    let evidenceUrl = null;
    let evidenceType = null;

    if (req.file) {
      try {
        const b64 = `data:${req.file.mimetype};base64,${req.file.buffer.toString('base64')}`;
        const uploadResult = await uploadFromTwilioUrl(b64, req.file.mimetype);
        if (uploadResult.success) {
          evidenceUrl = uploadResult.url;
          evidenceType = uploadResult.type;
        }
      } catch (uploadErr) {
        console.error('Evidence upload failed:', uploadErr);
      }
    }

    // Find nearest station
    let stationId = null;
    let finalAddress = address || null;

    if (locationLat && locationLng) {
      const station = await findNearestStation(parseFloat(locationLat), parseFloat(locationLng));
      if (station) stationId = station.id;
      if (!finalAddress) {
        finalAddress = await getAddressFromCoords(locationLat, locationLng);
      }
    } else {
      const fallback = await pool.query('SELECT id FROM police_stations LIMIT 1');
      if (fallback.rows[0]) stationId = fallback.rows[0].id;
    }

    // Credibility score
    const { score, isFlagged } = await calculateScore({
      description,
      locationLat,
      locationLng,
      evidenceUrl,
      userId: user?.id || null,
    });

    const caseId = generateCaseId();

    await pool.query(
      `INSERT INTO complaints
        (case_id, user_id, type, description, location_lat, location_lng, address,
         evidence_url, evidence_type, credibility_score, status, station_id, is_flagged)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'new', $11, $12)`,
      [
        caseId,
        user?.id || null,
        type,
        description || null,
        locationLat ? parseFloat(locationLat) : null,
        locationLng ? parseFloat(locationLng) : null,
        finalAddress,
        evidenceUrl,
        evidenceType,
        score,
        stationId,
        isFlagged,
      ]
    );

    res.json({ success: true, caseId, credibilityScore: score, isFlagged });
  } catch (err) {
    console.error('Complaint submission error:', err);
    res.status(500).json({ error: 'Failed to submit complaint' });
  }
});

// GET /api/citizen/track/:caseId
// SECURITY: Returns complaint info but NEVER user identity
router.get('/track/:caseId', async (req, res) => {
  const { caseId } = req.params;

  try {
    const result = await pool.query(
      `SELECT
        c.case_id, c.type, c.status, c.address, c.credibility_score,
        c.is_flagged, c.created_at, c.updated_at,
        ps.name as station_name
       FROM complaints c
       LEFT JOIN police_stations ps ON c.station_id = ps.id
       WHERE c.case_id = $1`,
      [caseId.toUpperCase()]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Complaint not found' });
    }

    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch complaint' });
  }
});

module.exports = router;
