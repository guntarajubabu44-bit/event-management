const multer = require('multer')
const { AppError, fail } = require('../utils/http')
const { captureException } = require('../utils/logger')

function notFoundHandler(req, res) {
  return fail(res, 'Route not found.', 404)
}

function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error)

  if (error instanceof AppError) {
    return fail(res, error.message, error.status)
  }

  if (error instanceof multer.MulterError) {
    const message =
      error.code === 'LIMIT_FILE_SIZE'
        ? error.field === 'videos'
          ? 'Each video must be smaller than 50 MB.'
          : 'Each image must be smaller than 5 MB.'
        : error.field === 'videos'
          ? 'Please upload no more than three videos.'
          : 'Please upload no more than 10 images.'
    return fail(res, message, 400)
  }

  if (
    error.message === 'Only JPG, PNG, WebP, and GIF image files are allowed.' ||
    error.message === 'Only MP4, WebM, and MOV video files are allowed.' ||
    error.message === 'Only image files are allowed.' ||
    error.message === 'Only video files are allowed.'
  ) {
    return fail(res, error.message, 400)
  }

  if (error.message === 'Not allowed by CORS') {
    return fail(res, 'Origin is not allowed by CORS.', 403)
  }

  if (error instanceof SyntaxError && error.status === 400 && 'body' in error) {
    return fail(res, 'Invalid JSON request payload.', 400)
  }

  if (error.name === 'CastError') {
    return fail(res, 'Invalid ID.', 400)
  }

  if (error.name === 'ValidationError') {
    return res.status(400).json({
      success: false,
      message: 'Validation failed.',
      errors: Object.values(error.errors).map((item) => ({
        field: item.path,
        message: item.message,
      })),
    })
  }

  if (error.code === 11000) {
    return fail(res, 'A record with this value already exists.', 409)
  }

  captureException(error, {
    requestId: req.requestId,
    method: req.method,
    path: req.originalUrl,
    userId: req.user?._id ? String(req.user._id) : undefined,
  })
  return fail(res, 'Internal server error.', 500)
}

module.exports = { notFoundHandler, errorHandler }
