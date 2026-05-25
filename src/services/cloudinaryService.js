const cloudinary = require('../config/cloudinary');

/**
 * Upload media (image/video) to Cloudinary
 * @param {string} fileUrl - URL or base64 of the file
 * @param {string} type - 'image' or 'video'
 * @returns {Object} - { url, publicId, type }
 */
async function uploadEvidence(fileUrl, type = 'image') {
  try {
    const resourceType = type === 'video' ? 'video' : 'image';

    const result = await cloudinary.uploader.upload(fileUrl, {
      folder: 'safereport/evidence',
      resource_type: resourceType,
      // Add watermark for evidence integrity
      transformation:
        type === 'image'
          ? [{ overlay: { font_family: 'Arial', font_size: 20, text: 'SafeReport Evidence' }, gravity: 'south_east', x: 10, y: 10 }]
          : undefined,
    });

    return {
      success: true,
      url: result.secure_url,
      publicId: result.public_id,
      type: resourceType,
    };
  } catch (error) {
    console.error('Cloudinary upload error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Upload media from Twilio media URL
 * Twilio provides direct URLs for media messages
 */
async function uploadFromTwilioUrl(mediaUrl, contentType) {
  const type = contentType && contentType.startsWith('video') ? 'video' : 'image';
  return uploadEvidence(mediaUrl, type);
}

module.exports = { uploadEvidence, uploadFromTwilioUrl };
