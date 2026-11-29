import mongoose from 'mongoose';

const subscriptionSchema = new mongoose.Schema(
  {
    subscriber: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    channel: { type: mongoose.Schema.Types.ObjectId, ref: 'Channel', required: true, index: true },
    channelOwner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    notificationPreference: {
      type: String,
      enum: ['all', 'personalized', 'none'],
      default: 'all'
    }
  },
  { timestamps: true }
);

subscriptionSchema.index({ subscriber: 1, channel: 1 }, { unique: true });

export default mongoose.model('Subscription', subscriptionSchema);
