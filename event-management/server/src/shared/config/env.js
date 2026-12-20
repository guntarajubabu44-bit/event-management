const { v2: cloudinary } = require('cloudinary')
const Razorpay = require('razorpay')
const nodemailer = require('nodemailer')

const port = Number(process.env.PORT || 5000)
const HOLD_MINUTES = Math.max(1, Number(process.env.BOOKING_HOLD_MINUTES || 10))
const ACCESS_TOKEN_TTL = process.env.ACCESS_TOKEN_EXPIRES_IN || '15m'
const REFRESH_TOKEN_DAYS = Math.max(1, Number(process.env.REFRESH_TOKEN_DAYS || 7))

let runtimeSmtpConfig = null

function normalizeSmtpPassword(host, password) {
  const raw = String(password || '')
  if (!raw) return ''
  // Google App Passwords are displayed in 4-char space-separated groups.
  return /gmail|googlemail/i.test(String(host || '')) ? raw.replace(/\s+/g, '') : raw
}

function setRuntimeSmtpConfig(config) {
  if (!config || !config.enabled || !config.host || !config.user || !config.password) {
    runtimeSmtpConfig = null
    return null
  }
  runtimeSmtpConfig = {
    enabled: true,
    provider: config.provider === 'smtp' ? 'smtp' : 'gmail',
    host: String(config.host).trim(),
    port: Number(config.port || 587),
    secure: Boolean(config.secure),
    user: String(config.user).trim(),
    password: normalizeSmtpPassword(config.host, config.password),
    from: String(config.from || '').trim(),
  }
  return runtimeSmtpConfig
}

function getEffectiveSmtpConfig() {
  if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASSWORD) {
    const host = String(process.env.SMTP_HOST).trim()
    const portNum = Number(process.env.SMTP_PORT || 587)
    return {
      source: 'env',
      provider: /gmail|googlemail/i.test(host) ? 'gmail' : 'smtp',
      host,
      port: portNum,
      secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : portNum === 465,
      user: String(process.env.SMTP_USER).trim(),
      password: normalizeSmtpPassword(host, process.env.SMTP_PASSWORD),
      from: String(process.env.MAIL_FROM || '').trim(),
    }
  }
  if (runtimeSmtpConfig?.enabled) {
    return { source: 'admin', ...runtimeSmtpConfig }
  }
  return null
}

function getDefaultMailFrom() {
  if (process.env.MAIL_FROM && process.env.MAIL_FROM.trim()) {
    return process.env.MAIL_FROM.trim()
  }
  const smtp = getEffectiveSmtpConfig()
  if (smtp?.from) return smtp.from
  if (smtp?.user) return `Tickety <${smtp.user}>`
  return 'Tickety <no-reply@tickety.app>'
}

function getJwtSecret() {
  const secret = process.env.JWT_SECRET || 'local-development-secret-change-before-deploy'
  if (
    process.env.NODE_ENV === 'production' &&
    (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32)
  ) {
    throw new Error('Set JWT_SECRET to a random value of at least 32 characters in production.')
  }
  return secret
}

function getRazorpay() {
  return process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET
    ? new Razorpay({
        key_id: process.env.RAZORPAY_KEY_ID,
        key_secret: process.env.RAZORPAY_KEY_SECRET,
      })
    : null
}

function getMailer() {
  const cfg = getEffectiveSmtpConfig()
  if (!cfg) return null
  return nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: { user: cfg.user, pass: cfg.password },
  })
}

function configureCloudinary() {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true,
  })
  return cloudinary
}

module.exports = {
  port,
  HOLD_MINUTES,
  ACCESS_TOKEN_TTL,
  REFRESH_TOKEN_DAYS,
  getJwtSecret,
  getRazorpay,
  getMailer,
  setRuntimeSmtpConfig,
  getEffectiveSmtpConfig,
  getDefaultMailFrom,
  configureCloudinary,
}
