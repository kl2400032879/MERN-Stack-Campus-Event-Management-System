import mongoose from 'mongoose'

const registrationSchema = new mongoose.Schema({
  event: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Event',
    required: true,
  },
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  studentName: {
    type: String,
    required: true,
    trim: true,
    maxlength: 100,
  },
  studentEmail: {
    type: String,
    required: true,
    trim: true,
    lowercase: true,
    maxlength: 254,
  },
  status: {
    type: String,
    enum: ['registered', 'cancelled'],
    default: 'registered',
    required: true,
  },
  attendance: {
    type: String,
    enum: ['unmarked', 'present', 'absent'],
    default: 'unmarked',
    required: true,
  },
}, { timestamps: true })

registrationSchema.index({ event: 1, user: 1 }, { unique: true })
registrationSchema.index({ user: 1, status: 1, createdAt: -1 })
registrationSchema.index({ event: 1, status: 1, createdAt: 1 })

export const Registration = mongoose.model('Registration', registrationSchema)
