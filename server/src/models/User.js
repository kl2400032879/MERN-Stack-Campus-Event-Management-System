import mongoose from 'mongoose'

const userSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true,
    maxlength: 100,
  },
  email: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    trim: true,
    maxlength: 254,
  },
  passwordHash: {
    type: String,
    required: true,
    select: false,
  },
  role: {
    type: String,
    enum: ['student', 'admin'],
    default: 'student',
    required: true,
  },
  emailVerified: {
    type: Boolean,
    default: true,
    required: true,
  },
  emailVerificationCodeHash: {
    type: String,
    select: false,
  },
  emailVerificationExpiresAt: {
    type: Date,
    select: false,
  },
  emailVerificationAttempts: {
    type: Number,
    default: 0,
    min: 0,
    select: false,
  },
  emailVerificationLastSentAt: {
    type: Date,
    select: false,
  },
}, { timestamps: true })

export const User = mongoose.model('User', userSchema)
