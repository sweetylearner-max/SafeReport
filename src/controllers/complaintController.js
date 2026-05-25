const pool = require('../config/db');
const { sendStatusUpdate } = require('../services/twilioService');

/**
 * GET /api/complaints
 * Get all complaints for the officer's station
 * SECURITY: Never returns encrypted_phone or any user identity
 */
async function getComplaints(req, res) {
  const { status, search, sort = 'created_at', order = 'DESC', page = 1, limit = 20 } = req.query;
  const stationId = req.officer.stationId;
  const offset = (page - 1) * limit;

  try {
    let whereClause = 'WHERE c.station_id = $1';
    const params = [stationId];
    let paramIdx = 2;

    if (status && status !== 'all') {
      whereClause += ` AND c.status = $${paramIdx}`;
      params.push(status);
      paramIdx++;
    }

    if (search) {
      whereClause += ` AND c.case_id ILIKE $${paramIdx}`;
      params.push(`%${search}%`);
      paramIdx++;
    }

    const validSorts = ['created_at', 'credibility_score', 'status'];
    const sortColumn = validSorts.includes(sort) ? sort : 'created_at';
    const sortOrder = order === 'ASC' ? 'ASC' : 'DESC';

    const query = `
      SELECT 
        c.id,
        c.case_id,
        c.type,
        c.description,
        c.location_lat,
        c.location_lng,
        c.address,
        c.evidence_url,
        c.evidence_type,
        c.credibility_score,
        c.status,
        c.is_flagged,
        c.created_at,
        c.updated_at,
        ps.name as station_name
      FROM complaints c
      LEFT JOIN police_stations ps ON c.station_id = ps.id
      ${whereClause}
      ORDER BY c.${sortColumn} ${sortOrder}
      LIMIT $${paramIdx} OFFSET $${paramIdx + 1}
    `;
    params.push(limit, offset);

    const countQuery = `
      SELECT COUNT(*) FROM complaints c ${whereClause}
    `;

    const [results, countResult] = await Promise.all([
      pool.query(query, params),
      pool.query(countQuery, params.slice(0, paramIdx - 1)),
    ]);

    res.json({
      complaints: results.rows,
      total: parseInt(countResult.rows[0].count),
      page: parseInt(page),
      totalPages: Math.ceil(countResult.rows[0].count / limit),
    });
  } catch (error) {
    console.error('Get complaints error:', error);
    res.status(500).json({ error: 'Failed to fetch complaints' });
  }
}

/**
 * GET /api/complaints/stats
 * Dashboard statistics - last 7 days chart data
 */
async function getStats(req, res) {
  const stationId = req.officer.stationId;

  try {
    // Daily counts for last 7 days
    const dailyStats = await pool.query(
      `SELECT 
        DATE(created_at) as date,
        COUNT(*) as total,
        COUNT(*) FILTER (WHERE status = 'resolved') as resolved,
        COUNT(*) FILTER (WHERE status = 'new') as new,
        COUNT(*) FILTER (WHERE is_flagged = true) as flagged
       FROM complaints
       WHERE station_id = $1 
         AND created_at >= NOW() - INTERVAL '7 days'
       GROUP BY DATE(created_at)
       ORDER BY date ASC`,
      [stationId]
    );

    // Overall summary
    const summary = await pool.query(
      `SELECT
        COUNT(*) as total,
        COUNT(*) FILTER (WHERE status = 'new') as new_count,
        COUNT(*) FILTER (WHERE status = 'in-progress') as in_progress,
        COUNT(*) FILTER (WHERE status = 'resolved') as resolved,
        COUNT(*) FILTER (WHERE is_flagged = true) as flagged,
        COUNT(*) FILTER (WHERE DATE(created_at) = CURRENT_DATE) as today
       FROM complaints
       WHERE station_id = $1`,
      [stationId]
    );

    // Recent 5 complaints
    const recent = await pool.query(
      `SELECT case_id, type, status, credibility_score, is_flagged, created_at
       FROM complaints
       WHERE station_id = $1
       ORDER BY created_at DESC
       LIMIT 5`,
      [stationId]
    );

    res.json({
      daily: dailyStats.rows,
      summary: summary.rows[0],
      recent: recent.rows,
    });
  } catch (error) {
    console.error('Stats error:', error);
    res.status(500).json({ error: 'Failed to fetch stats' });
  }
}

/**
 * GET /api/complaints/:caseId
 * Get single complaint details
 * SECURITY: No user identity returned
 */
async function getComplaintDetail(req, res) {
  const { caseId } = req.params;
  const stationId = req.officer.stationId;

  try {
    const result = await pool.query(
      `SELECT 
        c.id,
        c.case_id,
        c.type,
        c.description,
        c.location_lat,
        c.location_lng,
        c.address,
        c.evidence_url,
        c.evidence_type,
        c.credibility_score,
        c.status,
        c.is_flagged,
        c.created_at,
        c.updated_at,
        ps.name as station_name,
        ps.phone as station_phone
      FROM complaints c
      LEFT JOIN police_stations ps ON c.station_id = ps.id
      WHERE c.case_id = $1 AND c.station_id = $2`,
      [caseId, stationId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Complaint not found' });
    }

    res.json(result.rows[0]);
  } catch (error) {
    console.error('Get complaint detail error:', error);
    res.status(500).json({ error: 'Failed to fetch complaint' });
  }
}

/**
 * PATCH /api/complaints/:caseId/status
 * Update complaint status
 * If marked as fake: increment user fake_count, auto-block if >= 3
 */
async function updateStatus(req, res) {
  const { caseId } = req.params;
  const { status } = req.body;
  const stationId = req.officer.stationId;

  const validStatuses = ['new', 'in-progress', 'resolved', 'fake'];
  if (!validStatuses.includes(status)) {
    return res.status(400).json({ error: 'Invalid status' });
  }

  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // Get complaint and user_id
    const complaintResult = await client.query(
      `SELECT c.*, u.encrypted_phone, u.fake_count
       FROM complaints c
       LEFT JOIN users u ON c.user_id = u.id
       WHERE c.case_id = $1 AND c.station_id = $2`,
      [caseId, stationId]
    );

    if (complaintResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Complaint not found' });
    }

    const complaint = complaintResult.rows[0];

    // Update complaint status
    await client.query(
      `UPDATE complaints SET status = $1, updated_at = NOW() WHERE case_id = $2`,
      [status, caseId]
    );

    // If marked as fake, increment user's fake_count
    if (status === 'fake' && complaint.user_id) {
      const newFakeCount = (complaint.fake_count || 0) + 1;
      const shouldBlock = newFakeCount >= 3;

      await client.query(
        `UPDATE users SET fake_count = $1, is_blocked = $2 WHERE id = $3`,
        [newFakeCount, shouldBlock, complaint.user_id]
      );
    }

    await client.query('COMMIT');

    // Send WhatsApp notification to user (non-blocking)
    if (complaint.encrypted_phone) {
      sendStatusUpdate(complaint.encrypted_phone, status, caseId).catch((err) =>
        console.error('WhatsApp notification failed:', err)
      );
    }

    res.json({ message: 'Status updated successfully', caseId, status });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Update status error:', error);
    res.status(500).json({ error: 'Failed to update status' });
  } finally {
    client.release();
  }
}

module.exports = { getComplaints, getComplaintDetail, updateStatus, getStats };
