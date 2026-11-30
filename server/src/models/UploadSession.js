import mongoose from 'mongoose';

const uploadedPartSchema = new mongoose.Schema({
  partNumber: { type: Number, required: true },
  etag: { type: String, required: true }
}, { _id: false });

const uploadSessionSchema = new mongoose.Schema({
  uploadId: { type: String, required: true, unique: true, index: true },
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  video: { type: mongoose.Schema.Types.ObjectId, ref: 'Video', required: true, index: true },
  r2UploadId: { type: String, required: true },
  storageKey: { type: String, required: true },
  mode: { type: String, enum: ['r2', 'local'], default: 'r2' },
  fileName: { type: String, required: true },
  contentType: { type: String, required: true },
  sizeBytes: { type: Number, required: true, min: 1 },
  partSizeBytes: { type: Number, required: true },
  totalParts: { type: Number, required: true, min: 1 },
  parts: [uploadedPartSchema],
  status: {
    type: String,
    enum: ['initiated', 'uploading', 'completed', 'aborted', 'expired'],
    default: 'initiated',
    index: true
  },
  expiresAt: { type: Date, required: true, index: true }
}, { timestamps: true });

export default mongoose.model('UploadSession', uploadSessionSchema);
