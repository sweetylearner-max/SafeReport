const pool = require('../config/db');

/**
 * Haversine formula to calculate distance between two lat/lng points
 * @param {number} lat1 
 * @param {number} lng1 
 * @param {number} lat2 
 * @param {number} lng2 
 * @returns {number} - Distance in meters
 */
function haversineDistance(lat1, lng1, lat2, lng2) {
  const R = 6371000; // Earth radius in meters
  const toRad = (deg) => (deg * Math.PI) / 180;

  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c; // in meters
}

/**
 * Find the nearest police station from given coordinates
 * @param {number} lat - Latitude
 * @param {number} lng - Longitude
 * @returns {Object} - Nearest police station record
 */
async function findNearestStation(lat, lng) {
  try {
    const result = await pool.query('SELECT * FROM police_stations');
    const stations = result.rows;

    if (stations.length === 0) {
      throw new Error('No police stations found in database');
    }

    let nearest = null;
    let minDistance = Infinity;

    for (const station of stations) {
      const distance = haversineDistance(
        lat,
        lng,
        parseFloat(station.location_lat),
        parseFloat(station.location_lng)
      );

      if (distance < minDistance) {
        minDistance = distance;
        nearest = { ...station, distance_meters: Math.round(distance) };
      }
    }

    return nearest;
  } catch (error) {
    console.error('Error finding nearest station:', error);
    // Fallback: return first station
    const fallback = await pool.query('SELECT * FROM police_stations LIMIT 1');
    return fallback.rows[0];
  }
}

/**
 * Get approximate address from coordinates (reverse geocoding)
 * Uses Google Maps API if key available, otherwise returns coordinates string
 */
async function getAddressFromCoords(lat, lng) {
  try {
    if (process.env.GOOGLE_MAPS_API_KEY) {
      const response = await fetch(
        `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&key=${process.env.GOOGLE_MAPS_API_KEY}`
      );
      const data = await response.json();
      if (data.results && data.results[0]) {
        return data.results[0].formatted_address;
      }
    }
    return `${lat}, ${lng}`;
  } catch {
    return `${lat}, ${lng}`;
  }
}

module.exports = { findNearestStation, getAddressFromCoords, haversineDistance };
