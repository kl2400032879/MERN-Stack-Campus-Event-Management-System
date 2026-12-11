import mongoose from 'mongoose'

const eventSchema = new mongoose.Schema({
  title: {
    type: String,
    required: true,
    trim: true,
    maxlength: 160,
  },
  description: {
    type: String,
    required: true,
    trim: true,
    maxlength: 5000,
  },
  category: {
    type: String,
    required: true,
    trim: true,
    maxlength: 80,
  },
  location: {
    type: String,
    required: true,
    trim: true,
    maxlength: 200,
  },
  organizer: {
    type: String,
    trim: true,
    maxlength: 120,
    default: '',
  },
  imageUrl: {
    type: String,
    trim: true,
    maxlength: 2048,
    default: '',
  },
  startAt: {
    type: Date,
    required: true,
  },
  registrationDeadline: {
    type: Date,
    required: true,
  },
  capacity: {
    type: Number,
    required: true,
    min: 1,
    validate: Number.isInteger,
  },
  registeredCount: {
    type: Number,
    default: 0,
    min: 0,
    validate: Number.isInteger,
  },
  status: {
    type: String,
    enum: ['draft', 'published', 'cancelled', 'completed'],
    default: 'draft',
    required: true,
  },
}, { timestamps: true })

eventSchema.index({ status: 1, startAt: 1 })
eventSchema.index({ category: 1, startAt: 1 })

export const Event = mongoose.model('Event', eventSchema)
