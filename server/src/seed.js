import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { connectDB, closeDB } from './config/db.js';
import User from './models/User.js';
import Channel from './models/Channel.js';
import Video from './models/Video.js';
import Comment from './models/Comment.js';
import Like from './models/Like.js';
import WatchEvent from './models/WatchEvent.js';
import VideoMetrics from './models/VideoMetrics.js';
import { ensureChannelForUser } from './services/channelService.js';

const MUX_HLS = 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8';
const APPLE_HLS = 'https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_fmp4/master.m3u8';

async function seed() {
  await connectDB();
  console.log('Clearing existing seed data...');
  await Promise.all([
    User.deleteMany({}),
    Channel.deleteMany({}),
    Video.deleteMany({}),
    Comment.deleteMany({}),
    Like.deleteMany({}),
    WatchEvent.deleteMany({}),
    VideoMetrics.deleteMany({})
  ]);

  console.log('Creating demo users and channels...');
  const passwordHash = await bcrypt.hash('password123', 10);
  const alice = await User.create({
    name: 'Warner Pictures Studio',
    email: 'alice@vyntra.io',
    passwordHash
  });

  const bob = await User.create({
    name: 'Universal Cinema Lab',
    email: 'bob@vyntra.io',
    passwordHash
  });

  await Promise.all([ensureChannelForUser(alice), ensureChannelForUser(bob)]);

  console.log('Creating showcase trailer catalog...');
  const now = Date.now();
  const sampleVideos = [
    {
      owner: alice._id,
      title: 'Dune: Part Two — Official Cinema Trailer',
      description:
        'Paul Atreides unites with Chani and the Fremen while on a warpath of revenge against the conspirators who destroyed his family. Experience the epic continuation in adaptive 4K-mastered HLS.',
      category: 'Travel',
      tags: ['dune', 'scifi', 'trailer', 'imax'],
      videoUrl: MUX_HLS,
      hlsMasterUrl: MUX_HLS,
      thumbnailUrl: '/thumbnails/dune-part-two.jpg',
      durationSec: 184,
      viewCount: 148200,
      likes: [bob._id],
      status: 'ready',
      publishedAt: new Date(now - 1000 * 60 * 60 * 6)
    },
    {
      owner: bob._id,
      title: 'Oppenheimer — New Official Trailer',
      description:
        'Written and directed by Christopher Nolan, Oppenheimer thrusts audiences into the pulse-pounding paradox of the enigmatic physicist who risked destroying the world to save it.',
      category: 'Education',
      tags: ['oppenheimer', 'cinema', 'nolan', 'history'],
      videoUrl: MUX_HLS,
      hlsMasterUrl: MUX_HLS,
      thumbnailUrl: '/thumbnails/oppenheimer.jpg',
      durationSec: 187,
      viewCount: 129400,
      likes: [alice._id],
      status: 'ready',
      publishedAt: new Date(now - 1000 * 60 * 60 * 14)
    },
    {
      owner: alice._id,
      title: 'Spider-Man: Across the Spider-Verse — Trailer #2',
      description:
        'Miles Morales catapults across the Multiverse, encountering a team of Spider-People charged with protecting its very existence when heroes clash on how to handle a new threat.',
      category: 'Gaming',
      tags: ['spiderverse', 'animation', 'multiverse', 'trailer'],
      videoUrl: APPLE_HLS,
      hlsMasterUrl: APPLE_HLS,
      thumbnailUrl: '/thumbnails/spider-verse.jpg',
      durationSec: 162,
      viewCount: 112900,
      likes: [bob._id],
      status: 'ready',
      publishedAt: new Date(now - 1000 * 60 * 60 * 24)
    },
    {
      owner: bob._id,
      title: 'Avatar: The Way of Water — Official Trailer',
      description:
        'Set more than a decade after the events of the first film, Jake Sully and Neytiri fight to protect their family across the breathtaking oceanic reefs of Pandora.',
      category: 'Lifestyle',
      tags: ['avatar', 'pandora', 'vfx', 'ocean'],
      videoUrl: MUX_HLS,
      hlsMasterUrl: MUX_HLS,
      thumbnailUrl: '/thumbnails/avatar-way-of-water.jpg',
      durationSec: 148,
      viewCount: 98400,
      likes: [alice._id],
      status: 'ready',
      publishedAt: new Date(now - 1000 * 60 * 60 * 36)
    },
    {
      owner: alice._id,
      title: 'John Wick: Chapter 4 — Final Trailer',
      description:
        'With the price on his head ever increasing, John Wick uncovers a path to defeating The High Table across New York, Paris, Osaka, and Berlin.',
      category: 'Comedy',
      tags: ['johnwick', 'action', 'cinema', 'stunts'],
      videoUrl: APPLE_HLS,
      hlsMasterUrl: APPLE_HLS,
      thumbnailUrl: '/thumbnails/john-wick-4.jpg',
      durationSec: 155,
      viewCount: 86500,
      likes: [bob._id],
      status: 'ready',
      publishedAt: new Date(now - 1000 * 60 * 60 * 48)
    },
    {
      owner: bob._id,
      title: 'Interstellar — Official IMAX Showcase Trailer',
      description:
        'When Earth becomes uninhabitable in the future, a team of explorers travels through a newly discovered wormhole in space in an attempt to ensure humanity’s survival.',
      category: 'Technology',
      tags: ['interstellar', 'space', 'scifi', 'imax'],
      videoUrl: MUX_HLS,
      hlsMasterUrl: MUX_HLS,
      thumbnailUrl: '/thumbnails/interstellar.jpg',
      durationSec: 173,
      viewCount: 74300,
      likes: [alice._id],
      status: 'ready',
      publishedAt: new Date(now - 1000 * 60 * 60 * 72)
    }
  ];

  const createdVideos = await Video.insertMany(sampleVideos);

  await Like.insertMany(
    createdVideos.flatMap(v => (v.likes || []).map(userId => ({ user: userId, video: v._id })))
  );

  console.log('Seeding studio watch-time & retention analytics...');
  const metricsDocs = [];
  const watchEventDocs = [];
  const countries = ['IN', 'US', 'GB', 'CA', 'DE'];
  const buckets = ['0-25%', '25-50%', '50-75%', '75-100%'];

  for (let dayOffset = 0; dayOffset < 10; dayOffset += 1) {
    const dayDate = new Date(now - dayOffset * 86400000);
    const dateKey = dayDate.toISOString().slice(0, 10);

    createdVideos.forEach((vid, vIdx) => {
      const views = 420 + ((dayOffset * 73 + vIdx * 117) % 680);
      const watchTimeSeconds = views * (72 + vIdx * 9);
      metricsDocs.push({
        video: vid._id,
        channelOwner: vid.owner,
        date: dateKey,
        views,
        watchTimeSeconds,
        watchEventsCount: Math.max(4, Math.round(views / 45))
      });

      for (let b = 0; b < 4; b += 1) {
        const watchedSeconds = 35 + b * 32;
        watchEventDocs.push({
          video: vid._id,
          channelOwner: vid.owner,
          sessionId: `seed-${dateKey}-${vIdx}-${b}`,
          watchedSeconds,
          positionSec: watchedSeconds,
          durationSec: vid.durationSec || 160,
          retentionBucket: buckets[b],
          country: countries[(dayOffset + vIdx + b) % countries.length],
          occurredAt: new Date(dayDate.getTime() - b * 3600000)
        });
      }
    });
  }

  await Promise.all([
    VideoMetrics.insertMany(metricsDocs),
    WatchEvent.insertMany(watchEventDocs)
  ]);

  console.log('Adding demo comments...');
  const rootComment = await Comment.create({
    video: createdVideos[0]._id,
    user: bob._id,
    body: 'The sound design and desert cinematography in this trailer look unreal in adaptive HLS.'
  });

  await Comment.create({
    video: createdVideos[0]._id,
    user: alice._id,
    parent: rootComment._id,
    body: 'Switch the player quality to 720p/1080p in the settings menu to test manual bitrate lock!'
  });

  await Comment.create({
    video: createdVideos[1]._id,
    user: alice._id,
    body: 'The practical explosion sequence and score build-up still give chills.'
  });

  console.log('Database seeded successfully!');
  console.log('Demo accounts created:');
  console.log('  Email: alice@vyntra.io  |  Password: password123');
  console.log('  Email: bob@vyntra.io    |  Password: password123');
  await closeDB();
  process.exit(0);
}

seed().catch(err => {
  console.error('Seed error:', err);
  process.exit(1);
});
