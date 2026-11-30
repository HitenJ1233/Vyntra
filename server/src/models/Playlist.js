import mongoose from 'mongoose';

const playlistItemSchema = new mongoose.Schema(
  {
    video: { type: mongoose.Schema.Types.ObjectId, ref: 'Video', required: true },
    addedAt: { type: Date, default: Date.now }
  },
  { _id: false }
);

const playlistSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 100 },
    description: { type: String, default: '', trim: true, maxlength: 500 },
    isSystem: { type: Boolean, default: false },
    systemType: {
      type: String,
      enum: ['watch_later', null],
      default: null
    },
    visibility: {
      type: String,
      enum: ['private', 'public'],
      default: 'private'
    },
    items: { type: [playlistItemSchema], default: [] }
  },
  { timestamps: true }
);

playlistSchema.index({ owner: 1, updatedAt: -1 });
playlistSchema.index(
  { owner: 1, systemType: 1 },
  { unique: true, partialFilterExpression: { systemType: 'watch_later' } }
);

export default mongoose.model('Playlist', playlistSchema);
