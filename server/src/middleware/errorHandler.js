export function errorHandler(err, _req, res, _next) {
  // Handle MongoDB duplicate key errors cleanly
  if (err && err.code === 11000) {
    const keyField = Object.keys(err.keyPattern || {})[0] || 'field';
    if (keyField === 'transactionId') {
      return res.status(409).json({
        success: false,
        code: 'DUPLICATE_TRANSACTION_ID',
        message: 'This Transaction / Reference ID has already been used for another registration.',
      });
    }
    return res.status(409).json({
      success: false,
      code: 'DUPLICATE_RECORD',
      message: `Duplicate value detected for ${keyField}.`,
    });
  }

  // Handle Multer upload errors
  if (err && err.name === 'MulterError') {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({
        success: false,
        message: 'Uploaded screenshot exceeds the 3 MB size limit.',
      });
    }
    return res.status(400).json({
      success: false,
      message: `Upload error: ${err.message}`,
    });
  }

  const statusCode = err?.statusCode || 500;
  const isServerErr = statusCode >= 500;

  if (isServerErr) {
    console.error('[API ERROR]', err?.message || err);
  }

  return res.status(statusCode).json({
    success: false,
    code: err?.code || (isServerErr ? 'INTERNAL_ERROR' : 'REQUEST_ERROR'),
    message:
      isServerErr && process.env.NODE_ENV === 'production' && !err?.statusCode
        ? 'An unexpected server error occurred. Please try again.'
        : err?.message || 'Request failed.',
  });
}
