const { createHmac, randomInt, timingSafeEqual } = require('crypto')
const bcrypt = require('bcryptjs')
const { RefreshToken } = require('./model')
const { User } = require('../users/model')
const { safeUserDto } = require('../users/service')
const { getJwtSecret } = require('../../shared/config/env')
const { AppError } = require('../../shared/utils/http')
const {
  buildAuthCodeEmail,
  isEmailDeliveryConfigured,
  sendMailImmediate,
  sendMailSafe,
} = require('../../shared/utils/mailer')
const { clearSessionCookies, issueAuthSession } = require('../../shared/middleware/auth')
const { emitAdminDashboardUpdate } = require('../../shared/realtime/socket')

async function registerUser(res, body) {
  const secret = getJwtSecret()
  const emailConfigured = isEmailDeliveryConfigured()
  const email = body.email.toLowerCase()
  if (await User.exists({ email })) {
    throw new AppError('An account with this email already exists.', 409)
  }

  const role = body.role === 'organizer' ? 'organizer' : 'customer'
  const organizerStatus = role === 'organizer' ? 'pending' : 'approved'
  const verificationCode = String(randomInt(100000, 1000000))
  const verificationHash = createHmac('sha256', secret)
    .update(`verify:${email}:${verificationCode}`)
    .digest('hex')

  const user = await User.create({
    name: body.name,
    email,
    password: body.password,
    phone: body.phone.replace(/^\+91[-\s]?/, ''),
    state: body.state,
    city: body.city,
    role,
    organizerStatus,
    emailVerified: false,
    marketingConsent: Boolean(body.marketingConsent),
    marketingConsentAt: body.marketingConsent ? new Date() : null,
    emailVerificationTokenHash: verificationHash,
    emailVerificationExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
  })
  emitAdminDashboardUpdate()

  await sendMailSafe({
    to: email,
    subject: 'Verify your Tickety email',
    text: `Your Tickety email verification code is ${verificationCode}. It expires in 24 hours.`,
    html: buildAuthCodeEmail({
      eyebrow: 'EMAIL VERIFICATION',
      title: 'Verify your Tickety email',
      intro: 'Enter this 6-digit code in your account settings or dashboard to verify your email address for booking passes and alerts.',
      badgeText: 'Verify email',
      badgeColor: '#00796B',
      code: verificationCode,
      expiresText: '24 hours',
      ctaLabel: 'Open Tickety Settings',
      ctaUrl: `${(process.env.CLIENT_URL || 'http://localhost:5173').split(',')[0].trim().replace(/\/+$/, '')}/settings`,
    }),
    category: 'email_verification',
    refId: String(user._id),
  })

  const devVerification =
    !emailConfigured && process.env.NODE_ENV !== 'production' ? { verificationToken: verificationCode } : {}

  if (role === 'organizer') {
    return {
      data: { user: safeUserDto(user), approvalRequired: true, ...devVerification },
      message:
        'Organizer application received. An admin must approve the account before you can manage events.',
    }
  }

  const session = await issueAuthSession(res, user, { rememberMe: Boolean(body.rememberMe) })
  return {
    data: { user: safeUserDto(user), token: session.token, ...devVerification },
  }
}

async function verifyEmailCode({ email, otp }) {
  const secret = getJwtSecret()
  const normalized = email.toLowerCase()
  const user = await User.findOne({ email: normalized }).select(
    '+emailVerificationTokenHash +emailVerificationExpiresAt',
  )
  if (
    !user ||
    !user.emailVerificationTokenHash ||
    !user.emailVerificationExpiresAt ||
    user.emailVerificationExpiresAt < new Date()
  ) {
    throw new AppError('The verification code is invalid or expired.', 400)
  }

  const expected = Buffer.from(user.emailVerificationTokenHash, 'hex')
  const supplied = createHmac('sha256', secret)
    .update(`verify:${normalized}:${otp}`)
    .digest()
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
    throw new AppError('The verification code is invalid or expired.', 400)
  }

  user.emailVerified = true
  user.emailVerificationTokenHash = undefined
  user.emailVerificationExpiresAt = undefined
  await user.save()
  return { emailVerified: true, user: safeUserDto(user) }
}

async function resendVerificationCode(emailInput) {
  const secret = getJwtSecret()
  const emailConfigured = isEmailDeliveryConfigured()
  const email = emailInput.toLowerCase()
  const user = await User.findOne({ email })
  let verificationCode
  if (user && !user.emailVerified) {
    verificationCode = String(randomInt(100000, 1000000))
    user.emailVerificationTokenHash = createHmac('sha256', secret)
      .update(`verify:${email}:${verificationCode}`)
      .digest('hex')
    user.emailVerificationExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000)
    await user.save()
    await sendMailSafe({
      to: email,
      subject: 'Verify your Tickety email',
      text: `Your Tickety email verification code is ${verificationCode}. It expires in 24 hours.`,
      html: buildAuthCodeEmail({
        eyebrow: 'EMAIL VERIFICATION',
        title: 'Verify your Tickety email',
        intro: 'Use this fresh 6-digit verification code to confirm your Tickety email address.',
        badgeText: 'Verify email',
        badgeColor: '#00796B',
        code: verificationCode,
        expiresText: '24 hours',
      }),
      category: 'email_verification',
      refId: String(user._id),
    })
  }
  return {
    sent: true,
    ...(!emailConfigured && verificationCode && process.env.NODE_ENV !== 'production'
      ? { verificationToken: verificationCode }
      : {}),
  }
}

function assertPortalRoleMatch(user, portal) {
  if (!portal || !user) return
  if (portal === 'admin' && user.role !== 'admin') {
    throw new AppError(
      'This account does not have Administrator access. Please sign in through the User Login page.',
      403,
    )
  }
  if (portal === 'user' && user.role === 'admin') {
    throw new AppError(
      'Administrator accounts must sign in through the Admin Login page.',
      403,
    )
  }
}

async function requestLoginOtp({ channel, identifier, portal }) {
  const secret = getJwtSecret()
  const emailDeliveryConfigured = isEmailDeliveryConfigured()
  const phoneDeliveryConfigured = Boolean(
    process.env.MSG91_AUTH_KEY && process.env.MSG91_TEMPLATE_ID,
  )
  const deliveryConfigured =
    channel === 'email' ? emailDeliveryConfigured : phoneDeliveryConfigured
  if (!deliveryConfigured && process.env.NODE_ENV === 'production') {
    throw new AppError(
      channel === 'email'
        ? 'Email OTP login is not configured. Set the SMTP settings on the server.'
        : 'Phone OTP login is not configured. Set MSG91_AUTH_KEY and MSG91_TEMPLATE_ID on the server.',
      503,
    )
  }

  const normalizedPhone = identifier.replace(/\D/g, '').replace(/^91(?=[6-9]\d{9}$)/, '')
  if (channel === 'phone' && !/^[6-9]\d{9}$/.test(normalizedPhone)) {
    throw new AppError('Enter a valid 10-digit Indian mobile number.', 400)
  }

  const user = await User.findOne(
    channel === 'email' ? { email: identifier.toLowerCase() } : { phone: normalizedPhone },
  )
  if (!user) {
    if (process.env.NODE_ENV !== 'production') {
      throw new AppError(
        'No account matches these details. Register first or check the email/mobile number.',
        404,
      )
    }
    return {
      data: { sent: true },
      message: 'If an active account matches those details, a sign-in code has been sent.',
    }
  }
  if (!user.isActive || user.status === 'suspended') {
    throw new AppError('This account is inactive. Contact support for help.', 403)
  }
  if (user.role === 'organizer' && user.organizerStatus !== 'approved') {
    throw new AppError(
      user.organizerStatus === 'rejected'
        ? 'Your organizer application was not approved. Contact support if you believe this is a mistake.'
        : 'Your organizer application is awaiting admin approval.',
      403,
    )
  }

  assertPortalRoleMatch(user, portal)

  const otp = String(randomInt(100000, 1000000))
  user.loginOtpHash = createHmac('sha256', secret)
    .update(`${user._id}:${channel}:${otp}`)
    .digest('hex')
  user.loginOtpChannel = channel
  user.loginOtpExpiresAt = new Date(Date.now() + 10 * 60 * 1000)
  user.loginOtpAttempts = 0
  await user.save()

  try {
    if (channel === 'email' && emailDeliveryConfigured) {
      await sendMailImmediate({
        to: user.email,
        subject: 'Your Tickety sign-in code',
        text: `Your Tickety sign-in code is ${otp}. It expires in 10 minutes. If you did not request this, ignore this email.`,
        html: buildAuthCodeEmail({
          eyebrow: 'SIGN-IN VERIFICATION',
          title: 'Your Tickety sign-in code',
          intro: `Hi ${user.name || 'there'}, use the 6-digit code below to sign in to your Tickety account.`,
          badgeText: 'Login OTP',
          badgeColor: '#C2185B',
          code: otp,
          expiresText: '10 minutes',
        }),
      })
    } else if (channel === 'phone' && phoneDeliveryConfigured) {
      const response = await fetch('https://control.msg91.com/api/v5/flow/', {
        method: 'POST',
        headers: { authkey: process.env.MSG91_AUTH_KEY, 'content-type': 'application/json' },
        body: JSON.stringify({
          template_id: process.env.MSG91_TEMPLATE_ID,
          recipients: [{ mobiles: `91${normalizedPhone}`, OTP: otp }],
        }),
        signal: AbortSignal.timeout(10000),
      })
      const deliveryResult = await response.json().catch(() => ({}))
      if (!response.ok || deliveryResult.type === 'error') {
        throw new Error(`MSG91 delivery failed with status ${response.status}`)
      }
    }
  } catch (error) {
    user.loginOtpHash = undefined
    user.loginOtpChannel = undefined
    user.loginOtpExpiresAt = undefined
    user.loginOtpAttempts = 0
    await user.save()
    console.error('Login OTP delivery failed:', error.message)
    throw new AppError(`Unable to send the sign-in code by ${channel}. Please try again later.`, 502)
  }

  return {
    data: {
      sent: true,
      ...(!deliveryConfigured && process.env.NODE_ENV !== 'production' ? { developmentOtp: otp } : {}),
    },
    message:
      !deliveryConfigured && process.env.NODE_ENV !== 'production'
        ? 'Development sign-in code generated. Use the code shown below; no email or SMS was sent.'
        : 'If an active account matches those details, a sign-in code has been sent.',
  }
}

async function verifyLoginOtp(res, { channel, identifier, otp, rememberMe, portal }) {
  const secret = getJwtSecret()
  const normalizedPhone = identifier.replace(/\D/g, '').replace(/^91(?=[6-9]\d{9}$)/, '')
  const accountFilter =
    channel === 'email' ? { email: identifier.toLowerCase() } : { phone: normalizedPhone }
  const user = await User.findOne(accountFilter).select(
    '+loginOtpHash +loginOtpChannel +loginOtpExpiresAt +loginOtpAttempts',
  )
  if (
    !user ||
    !user.loginOtpHash ||
    user.loginOtpChannel !== channel ||
    !user.loginOtpExpiresAt ||
    user.loginOtpExpiresAt < new Date() ||
    user.loginOtpAttempts >= 5
  ) {
    throw new AppError('The sign-in code is invalid or expired. Request a new code.', 400)
  }

  const expected = Buffer.from(user.loginOtpHash, 'hex')
  const supplied = createHmac('sha256', secret)
    .update(`${user._id}:${channel}:${otp}`)
    .digest()

  const attempt = await User.findOneAndUpdate(
    {
      _id: user._id,
      loginOtpHash: user.loginOtpHash,
      loginOtpChannel: channel,
      loginOtpExpiresAt: { $gt: new Date() },
      loginOtpAttempts: { $lt: 5 },
    },
    { $inc: { loginOtpAttempts: 1 } },
    { new: true },
  ).select('+loginOtpHash +loginOtpChannel +loginOtpExpiresAt +loginOtpAttempts')

  if (!attempt) {
    throw new AppError('The sign-in code is invalid or expired. Request a new code.', 400)
  }
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
    if (attempt.loginOtpAttempts >= 5) {
      await User.updateOne(
        { _id: attempt._id, loginOtpHash: attempt.loginOtpHash, loginOtpAttempts: attempt.loginOtpAttempts },
        {
          $unset: { loginOtpHash: 1, loginOtpChannel: 1, loginOtpExpiresAt: 1 },
          $set: { loginOtpAttempts: 0 },
        },
      )
    }
    throw new AppError('The sign-in code is invalid or expired. Request a new code.', 400)
  }

  const consumedUser = await User.findOneAndUpdate(
    {
      _id: attempt._id,
      loginOtpHash: attempt.loginOtpHash,
      loginOtpChannel: channel,
      loginOtpExpiresAt: { $gt: new Date() },
      loginOtpAttempts: attempt.loginOtpAttempts,
    },
    {
      $unset: { loginOtpHash: 1, loginOtpChannel: 1, loginOtpExpiresAt: 1 },
      $set: {
        loginOtpAttempts: 0,
        ...(channel === 'email' ? { emailVerified: true } : {}),
      },
    },
    { new: true },
  )
  if (!consumedUser) {
    throw new AppError('The sign-in code is invalid or expired. Request a new code.', 400)
  }
  if (!consumedUser.isActive || consumedUser.status === 'suspended') {
    throw new AppError('This account is inactive. Contact support for help.', 403)
  }
  if (consumedUser.role === 'organizer' && consumedUser.organizerStatus !== 'approved') {
    throw new AppError(
      consumedUser.organizerStatus === 'rejected'
        ? 'Your organizer application was not approved. Contact support if you believe this is a mistake.'
        : 'Your organizer application is awaiting admin approval.',
      403,
    )
  }
  assertPortalRoleMatch(consumedUser, portal)

  const session = await issueAuthSession(res, consumedUser, { rememberMe: Boolean(rememberMe) })
  return { user: safeUserDto(consumedUser, true), token: session.token }
}

async function loginWithPassword(res, { identifier, email, password, rememberMe, portal }) {
  const loginId = (identifier || email || '').trim()
  const user = await User.findOne({
    $or: [
      { email: loginId.toLowerCase() },
      { phone: loginId.replace(/^(?:\+91[-\s]?)|\D/g, '') },
    ],
  }).select('+password')
  if (
    !user ||
    !user.isActive ||
    user.status === 'suspended' ||
    !(await bcrypt.compare(password, user.password))
  ) {
    throw new AppError('Invalid email/mobile or password', 401)
  }
  if (user.role === 'organizer' && user.organizerStatus !== 'approved') {
    throw new AppError(
      user.organizerStatus === 'rejected'
        ? 'Your organizer application was not approved. Contact support if you believe this is a mistake.'
        : 'Your organizer application is awaiting admin approval.',
      403,
    )
  }
  assertPortalRoleMatch(user, portal)
  const session = await issueAuthSession(res, user, { rememberMe: Boolean(rememberMe) })
  return { user: safeUserDto(user, true), token: session.token }
}

async function requestPasswordReset(emailInput) {
  const secret = getJwtSecret()
  const emailConfigured = isEmailDeliveryConfigured()
  const email = emailInput.toLowerCase()
  const user = await User.findOne({ email })
  let resetToken
  if (user) {
    resetToken = String(randomInt(100000, 1000000))
    user.resetCodeHash = createHmac('sha256', secret)
      .update(`${email}:${resetToken}`)
      .digest('hex')
    user.resetCodeExpiresAt = new Date(Date.now() + 10 * 60 * 1000)
    await user.save()
    await sendMailSafe({
      to: email,
      subject: 'Your Tickety password reset code',
      text: `Your password reset code is ${resetToken}. It expires in 10 minutes. If you did not request this, ignore this email.`,
      html: buildAuthCodeEmail({
        eyebrow: 'PASSWORD RECOVERY',
        title: 'Reset your Tickety password',
        intro: 'Use the 6-digit code below to set a new password for your Tickety account.',
        badgeText: 'Reset password',
        badgeColor: '#C2185B',
        code: resetToken,
        expiresText: '10 minutes',
        ctaLabel: 'Open Password Reset',
        ctaUrl: `${(process.env.CLIENT_URL || 'http://localhost:5173').split(',')[0].trim().replace(/\/+$/, '')}/forgot-password`,
      }),
      category: 'password_reset',
      refId: String(user._id),
    })
  }
  return {
    accepted: true,
    ...(!emailConfigured && user && process.env.NODE_ENV !== 'production' ? { resetToken } : {}),
  }
}

async function resetUserPassword({ email: emailInput, otp, token, password }) {
  const secret = getJwtSecret()
  const code = otp || token
  if (!code) throw new AppError('Please check the highlighted fields.', 400)
  const email = emailInput.toLowerCase()
  const user = await User.findOne({ email }).select('+resetCodeHash +resetCodeExpiresAt +password')
  if (!user || !user.resetCodeHash || !user.resetCodeExpiresAt || user.resetCodeExpiresAt < new Date()) {
    throw new AppError('The reset code is invalid or expired.', 400)
  }
  const submitted = createHmac('sha256', secret).update(`${email}:${code}`).digest()
  const saved = Buffer.from(user.resetCodeHash, 'hex')
  if (saved.length !== submitted.length || !timingSafeEqual(saved, submitted)) {
    throw new AppError('The reset code is invalid or expired.', 400)
  }

  user.password = password
  user.tokenVersion = (user.tokenVersion || 0) + 1
  user.resetCodeHash = undefined
  user.resetCodeExpiresAt = undefined
  await user.save()
  await RefreshToken.updateMany(
    { user: user._id, revokedAt: null },
    { $set: { revokedAt: new Date() } },
  )
  return { reset: true }
}

async function changeUserPassword(res, user, { currentPassword, newPassword }) {
  const fullUser = await User.findById(user._id).select('+password')
  if (!fullUser) throw new AppError('Account not found.', 404)
  if (!(await bcrypt.compare(currentPassword, fullUser.password))) {
    throw new AppError('Current password is incorrect.', 401)
  }
  fullUser.password = newPassword
  fullUser.tokenVersion = (fullUser.tokenVersion || 0) + 1
  await fullUser.save()
  await RefreshToken.updateMany(
    { user: fullUser._id, revokedAt: null },
    { $set: { revokedAt: new Date() } },
  )
  const session = await issueAuthSession(res, fullUser)
  return { updated: true, token: session.token }
}

async function logoutEverywhere(res, user) {
  const fullUser = await User.findById(user._id)
  if (!fullUser) throw new AppError('Account not found.', 404)
  fullUser.tokenVersion = (fullUser.tokenVersion || 0) + 1
  await fullUser.save()
  await RefreshToken.updateMany(
    { user: fullUser._id, revokedAt: null },
    { $set: { revokedAt: new Date() } },
  )
  clearSessionCookies(res)
  return { loggedOutEverywhere: true }
}

module.exports = {
  registerUser,
  verifyEmailCode,
  resendVerificationCode,
  requestLoginOtp,
  verifyLoginOtp,
  loginWithPassword,
  requestPasswordReset,
  resetUserPassword,
  changeUserPassword,
  logoutEverywhere,
}
