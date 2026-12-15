import mongoose from 'mongoose';

const watchEventSchema = new mongoose.Schema(
  {
    video: { type: mongoose.Schema.Types.ObjectId, ref: 'Video', required: true, index: true },
    channelOwner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    sessionId: { type: String, default: '', trim: true, maxlength: 120 },
    watchedSeconds: { type: Number, required: true, min: 0, max: 3600 },
    positionSec: { type: Number, default: 0, min: 0 },
    durationSec: { type: Number, default: 0, min: 0 },
    retentionBucket: {
      type: String,
      enum: ['0-25%', '25-50%', '50-75%', '75-100%'],
      default: '0-25%'
    },
    country: { type: String, default: 'UNKNOWN', trim: true, maxlength: 16 },
    occurredAt: { type: Date, default: Date.now, index: true }
  },
  { timestamps: true }
);

watchEventSchema.index({ channelOwner: 1, occurredAt: -1 });
watchEventSchema.index({ video: 1, occurredAt: -1 });

export default mongoose.model('WatchEvent', watchEventSchema);
