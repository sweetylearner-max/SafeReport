const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const pool = require('../config/db');
require('dotenv').config();

/**
 * POST /api/auth/login
 * Officer login - returns JWT
 */
async function login(req, res) {
  const { username, password } = req.body;

  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password are required' });
  }

  try {
    const result = await pool.query(
      `SELECT o.*, ps.name as station_name 
       FROM officers o 
       LEFT JOIN police_stations ps ON o.station_id = ps.id
       WHERE o.username = $1`,
      [username]
    );

    const officer = result.rows[0];

    if (!officer) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const isValidPassword = await bcrypt.compare(password, officer.password_hash);

    if (!isValidPassword) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const token = jwt.sign(
      {
        id: officer.id,
        username: officer.username,
        stationId: officer.station_id,
        role: officer.role,
      },
      process.env.JWT_SECRET || 'fallback-secret',
      { expiresIn: '8h' }
    );

    res.json({
      token,
      officer: {
        id: officer.id,
        name: officer.name,
        username: officer.username,
        role: officer.role,
        stationId: officer.station_id,
        stationName: officer.station_name,
      },
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Server error during login' });
  }
}

/**
 * POST /api/auth/logout
 * Client-side JWT invalidation (stateless)
 */
function logout(req, res) {
  // JWT is stateless - client should delete token
  res.json({ message: 'Logged out successfully' });
}

module.exports = { login, logout };
