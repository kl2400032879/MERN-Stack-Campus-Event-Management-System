import mongoose from 'mongoose'

const emailOtpSchema = new mongoose.Schema({
  email: {
    type: String,
    required: true,
    lowercase: true,
    trim: true,
    maxlength: 254,
  },
  purpose: {
    type: String,
    enum: ['registration'],
    required: true,
  },
  otpHash: {
    type: String,
    select: false,
  },
  otpExpiresAt: {
    type: Date,
    required: true,
  },
  attempts: {
    type: Number,
    default: 0,
    min: 0,
    required: true,
  },
  lastSentAt: {
    type: Date,
    required: true,
  },
  sendWindowStartedAt: {
    type: Date,
    required: true,
  },
  sendCount: {
    type: Number,
    default: 0,
    min: 0,
    required: true,
  },
  sendWindowVersion: Number,
  verifiedAt: Date,
  deliveryFailureCount: {
    type: Number,
    min: 0,
  },
  lastDeliveryFailedAt: Date,
  retryAfterAt: Date,
  registrationTokenHash: {
    type: String,
    select: false,
  },
  registrationTokenExpiresAt: Date,
  consumedAt: Date,
  cleanupAt: {
    type: Date,
    required: true,
  },
}, { timestamps: true })

emailOtpSchema.index({ email: 1, purpose: 1 }, { unique: true })
emailOtpSchema.index({ cleanupAt: 1 }, { expireAfterSeconds: 0 })

export const EmailOtp = mongoose.model('EmailOtp', emailOtpSchema)
