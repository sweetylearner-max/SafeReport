-- SafeReport Database Schema
-- Run this file to initialize the database

CREATE TABLE IF NOT EXISTS police_stations (
  id SERIAL PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  address TEXT,
  location_lat DECIMAL(10,8) NOT NULL,
  location_lng DECIMAL(11,8) NOT NULL,
  jurisdiction_radius INTEGER DEFAULT 5000,
  phone VARCHAR(20),
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  encrypted_phone TEXT NOT NULL UNIQUE,
  otp_verified BOOLEAN DEFAULT FALSE,
  fake_count INTEGER DEFAULT 0,
  is_blocked BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS complaints (
  id SERIAL PRIMARY KEY,
  case_id VARCHAR(20) UNIQUE NOT NULL,
  user_id INTEGER REFERENCES users(id),
  type VARCHAR(50) NOT NULL,
  description TEXT,
  location_lat DECIMAL(10,8),
  location_lng DECIMAL(11,8),
  address TEXT,
  evidence_url TEXT,
  evidence_type VARCHAR(20),
  credibility_score INTEGER DEFAULT 50,
  status VARCHAR(20) DEFAULT 'new',
  station_id INTEGER REFERENCES police_stations(id),
  is_flagged BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS officers (
  id SERIAL PRIMARY KEY,
  station_id INTEGER REFERENCES police_stations(id),
  name VARCHAR(255),
  username VARCHAR(100) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role VARCHAR(20) DEFAULT 'officer',
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS otp_store (
  id SERIAL PRIMARY KEY,
  encrypted_phone TEXT NOT NULL,
  otp VARCHAR(6) NOT NULL,
  expires_at TIMESTAMP NOT NULL,
  used BOOLEAN DEFAULT FALSE
);

-- Indexes for performance
CREATE INDEX IF NOT EXISTS idx_complaints_station ON complaints(station_id);
CREATE INDEX IF NOT EXISTS idx_complaints_status ON complaints(status);
CREATE INDEX IF NOT EXISTS idx_complaints_created ON complaints(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_users_encrypted_phone ON users(encrypted_phone);

-- Sample police stations data (Hyderabad)
INSERT INTO police_stations (name, address, location_lat, location_lng, phone) VALUES
  ('Banjara Hills Police Station', 'Road No. 12, Banjara Hills, Hyderabad', 17.41500000, 78.44800000, '040-23151234'),
  ('Jubilee Hills Police Station', 'Film Nagar, Jubilee Hills, Hyderabad', 17.43200000, 78.40700000, '040-23551234'),
  ('Madhapur Police Station', 'Hi-Tech City, Madhapur, Hyderabad', 17.44800000, 78.38900000, '040-23001234'),
  ('Kukatpally Police Station', 'KPHB Colony, Kukatpally, Hyderabad', 17.48500000, 78.39500000, '040-23081234'),
  ('Begumpet Police Station', 'Begumpet, Hyderabad', 17.44700000, 78.46500000, '040-27901234')
ON CONFLICT DO NOTHING;

-- Sample officer (password: Admin@123)
-- bcrypt hash of 'Admin@123'
INSERT INTO officers (station_id, name, username, password_hash, role) VALUES
  (1, 'Inspector Ramesh Kumar', 'admin', '$2a$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 'admin'),
  (1, 'SI Priya Sharma', 'officer1', '$2a$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 'officer'),
  (2, 'Inspector Suresh Reddy', 'officer2', '$2a$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 'officer')
ON CONFLICT DO NOTHING;
