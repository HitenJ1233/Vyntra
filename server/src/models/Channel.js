import mongoose from 'mongoose';

const linkSchema = new mongoose.Schema(
  {
    label: { type: String, required: true, trim: true, maxlength: 40 },
    url: { type: String, required: true, trim: true, maxlength: 300 }
  },
  { _id: false }
);

const avatarMetaSchema = new mongoose.Schema(
  {
    url: { type: String, default: '' },
    key: { type: String, default: '' },
    mimeType: { type: String, default: '' },
    sizeBytes: { type: Number, default: 0 },
    updatedAt: { type: Date }
  },
  { _id: false }
);

const channelSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    handle: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      minlength: 3,
      maxlength: 40,
      match: /^[a-z0-9][a-z0-9_-]{1,38}[a-z0-9]$/
    },
    description: { type: String, default: '', maxlength: 2000 },
    avatarUrl: { type: String, default: '' },
    avatarMeta: { type: avatarMetaSchema, default: () => ({}) },
    bannerUrl: { type: String, default: '' },
    links: { type: [linkSchema], default: [] },
    subscriberCount: { type: Number, default: 0, min: 0 }
  },
  { timestamps: true }
);

export default mongoose.model('Channel', channelSchema);
