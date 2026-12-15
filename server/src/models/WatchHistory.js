import mongoose from 'mongoose';

const watchHistorySchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    video: { type: mongoose.Schema.Types.ObjectId, ref: 'Video', required: true, index: true },
    lastPositionSec: { type: Number, default: 0, min: 0 },
    durationSec: { type: Number, default: 0, min: 0 },
    watchedAt: { type: Date, default: Date.now, index: true }
  },
  { timestamps: true }
);

watchHistorySchema.index({ user: 1, video: 1 }, { unique: true });
watchHistorySchema.index({ user: 1, watchedAt: -1 });

export default mongoose.model('WatchHistory', watchHistorySchema);
