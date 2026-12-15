import mongoose from 'mongoose';

const renditionSchema = new mongoose.Schema({
  name: { type: String, required: true },
  width: { type: Number, required: true },
  height: { type: Number, required: true },
  bandwidth: { type: Number, required: true },
  playlistKey: { type: String, default: '' }
}, { _id: false });

const videoSchema = new mongoose.Schema({
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  title: { type: String, required: true, trim: true, maxlength: 120 },
  description: { type: String, default: '', maxlength: 3000 },
  category: { type: String, default: 'Other', index: true },
  tags: [{ type: String, trim: true }],
  videoUrl: { type: String, default: '' },
  originalFileUrl: { type: String, default: '' },
  thumbnailUrl: { type: String, default: '' },
  thumbnailKey: { type: String, default: '' },
  originalName: { type: String, default: '' },
  mimeType: { type: String, default: '' },
  sizeBytes: { type: Number, default: 0 },
  durationSec: { type: Number, default: 0 },
  storageKey: { type: String, default: '' },
  hlsMasterUrl: { type: String, default: '' },
  renditions: [renditionSchema],
  status: {
    type: String,
    enum: ['queued', 'uploaded', 'processing', 'ready', 'failed'],
    default: 'ready',
    index: true
  },
  processingProgress: { type: Number, default: 0, min: 0, max: 100 },
  processingStage: { type: String, default: 'queued' },
  processingError: { type: String, default: '' },
  viewCount: { type: Number, default: 0 },
  likes: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  publishedAt: { type: Date, default: Date.now, index: true }
}, { timestamps: true });

videoSchema.index({ title: 'text', description: 'text', tags: 'text' });
export default mongoose.model('Video', videoSchema);
