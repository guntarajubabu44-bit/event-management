const { validationResult } = require('express-validator')

class AppError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.name = 'AppError'
    this.status = status
  }
}

const ok = (res, data, status = 200, extra = {}) =>
  res.status(status).json({ success: true, data, ...extra })

const fail = (res, message, status = 400) => res.status(status).json({ success: false, message })

const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)

const asyncRoute = asyncHandler

const validate = (req, res, next) => {
  const errors = validationResult(req)
  return errors.isEmpty()
    ? next()
    : res.status(400).json({
        success: false,
        message: 'Please check the highlighted fields.',
        errors: errors.array().map(({ path, msg }) => ({ field: path, message: msg })),
      })
}

module.exports = { AppError, ok, fail, asyncHandler, asyncRoute, validate }
