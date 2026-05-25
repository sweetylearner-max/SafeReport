const pool = require('../config/db');

/**
 * Calculate credibility score for a complaint (0-100)
 * Higher score = more credible
 * 
 * Scoring breakdown:
 * - Base score: 30
 * - Has evidence (photo/video): +30
 * - Location shared: +20
 * - Description length (>50 chars): +20
 * - User has previous fake complaints: -20 per fake (max -40)
 * 
 * Auto-flag if score < 30
 */
async function calculateScore(complaintData) {
  const { description, locationLat, locationLng, evidenceUrl, userId } = complaintData;

  let score = 30; // Base score

  // +30 for evidence
  if (evidenceUrl) {
    score += 30;
  }

  // +20 for sharing location
  if (locationLat && locationLng) {
    score += 20;
  }

  // +20 for detailed description (more than 50 characters)
  if (description && description.trim().length > 50) {
    score += 20;
  } else if (description && description.trim().length > 20) {
    score += 10;
  }

  // Penalty for previous fake complaints
  if (userId) {
    try {
      const userResult = await pool.query(
        'SELECT fake_count FROM users WHERE id = $1',
        [userId]
      );
      if (userResult.rows.length > 0) {
        const fakeCount = userResult.rows[0].fake_count || 0;
        score -= Math.min(fakeCount * 20, 40); // Max -40 penalty
      }
    } catch (err) {
      console.error('Error fetching user fake count:', err);
    }
  }

  // Clamp score between 0 and 100
  score = Math.max(0, Math.min(100, score));

  return {
    score,
    isFlagged: score < 30,
    breakdown: {
      hasEvidence: !!evidenceUrl,
      hasLocation: !!(locationLat && locationLng),
      hasDescription: !!(description && description.trim().length > 50),
    },
  };
}

/**
 * Get credibility label based on score
 */
function getCredibilityLabel(score) {
  if (score >= 61) return { label: 'High', color: 'green' };
  if (score >= 31) return { label: 'Medium', color: 'yellow' };
  return { label: 'Low', color: 'red' };
}

module.exports = { calculateScore, getCredibilityLabel };
