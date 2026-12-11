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
  status: {
    type: String,
    enum: ['registered', 'cancelled'],
    default: 'registered',
    required: true,
  },
}, { timestamps: true })

registrationSchema.index({ event: 1, user: 1 }, { unique: true })
registrationSchema.index({ user: 1, status: 1, createdAt: -1 })

export const Registration = mongoose.model('Registration', registrationSchema)
