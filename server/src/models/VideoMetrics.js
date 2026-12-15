import mongoose from 'mongoose';

const videoMetricsSchema = new mongoose.Schema(
  {
    video: { type: mongoose.Schema.Types.ObjectId, ref: 'Video', required: true, index: true },
    channelOwner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    date: { type: String, required: true, index: true }, // YYYY-MM-DD (UTC)
    views: { type: Number, default: 0, min: 0 },
    watchTimeSeconds: { type: Number, default: 0, min: 0 },
    watchEventsCount: { type: Number, default: 0, min: 0 }
  },
  { timestamps: true }
);

videoMetricsSchema.index({ video: 1, date: 1 }, { unique: true });
videoMetricsSchema.index({ channelOwner: 1, date: -1 });

export default mongoose.model('VideoMetrics', videoMetricsSchema);
