/**
 * TEMPORARY DEVELOPMENT MOCK DATA & IN-MEMORY API ROUTES
 * ---------------------------------------------------------------------------
 * Active ONLY when no PostgreSQL database is configured (`!isDatabaseConfigured`).
 * All data lives in server memory and resets when the server restarts.
 *
 * To remove permanently later:
 *   1. Delete this file (`src/server/devMockRoutes.ts`) and `public/mock-media/`.
 *   2. Remove the `registerDevMockRoutes` import and `if (!isDatabaseConfigured)` block
 *      in `src/server/app.ts`.
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import {
  clearSessionCookie,
  extractAuthToken,
  hashPassword,
  setMockUserResolver,
  setSessionCookie,
  signSessionToken,
  verifyCookieCsrf,
  verifyPassword,
  verifySessionToken,
  type DbUser,
} from './auth.ts';
import { isSafeMediaOrHttpUrl, slugify, type FollowStatus } from './helpers.ts';
import { ADMIN_PERMISSIONS } from './permissions.ts';

interface MockUser {
  id: number;
  uid: string;
  username: string;
  email: string;
  passwordHash: string;
  firstName: string;
  lastName: string;
  bio: string;
  avatarUrl: string;
  coverUrl: string;
  dateOfBirth: string | null;
  location: string;
  workplace: string;
  education: string;
  website: string;
  role: string;
  status: string;
  emailVerified: boolean;
  privacyPosts: 'public' | 'friends' | 'only_me';
  privacyFriendRequests: 'everyone' | 'friends_of_friends';
  privacyFriendsList: 'public' | 'friends' | 'only_me';
  privacySearchable: boolean;
  privacyComments: 'everyone' | 'friends';
  showOnlineStatus: boolean;
  notifyLikes: boolean;
  notifyComments: boolean;
  notifyFriendRequests: boolean;
  notifyMessages: boolean;
  isOnline: boolean;
  lastSeenAt: Date;
  createdAt: Date;
}

interface MockMedia {
  id: number;
  url: string;
  thumbnailUrl: string;
  mediaType: string;
  caption: string;
  durationSec: number;
  width: number;
  height: number;
  allowDownloads: boolean;
  subtitles: Array<{ lang: string; label: string; url: string }>;
}

interface MockPost {
  id: number;
  authorId: number;
  groupId: number | null;
  pageId: number | null;
  eventId: number | null;
  sharedPostId: number | null;
  postType: string;
  content: string;
  linkUrl: string;
  linkTitle: string;
  location: string;
  audience: 'public' | 'friends' | 'only_me';
  viewCount: number;
  isDeleted: boolean;
  media: MockMedia[];
  createdAt: Date;
  updatedAt: Date;
}

interface MockReaction {
  postId: number;
  userId: number;
  type: 'like' | 'love' | 'care' | 'haha' | 'wow' | 'sad' | 'angry';
}

interface MockComment {
  id: number;
  postId: number;
  authorId: number;
  parentId: number | null;
  content: string;
  mediaUrl?: string;
  mediaType?: string;
  isDeleted: boolean;
  likedBy: Set<number>;
  createdAt: Date;
  updatedAt: Date;
}

interface MockStory {
  id: number;
  authorId: number;
  mediaUrl: string;
  mediaType: 'image' | 'video' | 'text';
  caption: string;
  textOverlay: string;
  bgColor: string;
  privacy: 'public' | 'friends';
  viewers: Map<number, Date>;
  expiresAt: Date;
  createdAt: Date;
}

interface MockFriendship {
  requesterId: number;
  addresseeId: number;
  status: 'accepted' | 'pending';
  createdAt: Date;
  updatedAt: Date;
}

interface MockGroup {
  id: number;
  name: string;
  slug: string;
  description: string;
  privacy: 'public' | 'private';
  coverUrl: string;
  rules: string;
  creatorId: number;
  members: Array<{ userId: number; role: 'admin' | 'moderator' | 'member'; status: 'active' | 'pending'; createdAt: Date }>;
  createdAt: Date;
}

interface MockPage {
  id: number;
  name: string;
  slug: string;
  category: 'business' | 'creator' | 'community' | 'organization';
  description: string;
  avatarUrl: string;
  coverUrl: string;
  ownerId: number;
  adminIds: Set<number>;
  followerIds: Set<number>;
  createdAt: Date;
}

interface MockListing {
  id: number;
  sellerId: number;
  title: string;
  description: string;
  priceCents: number;
  currency: string;
  category: string;
  condition: string;
  location: string;
  images: string[];
  status: 'active' | 'sold';
  createdAt: Date;
}

interface MockEvent {
  id: number;
  title: string;
  description: string;
  coverUrl: string;
  startTime: Date;
  endTime: Date | null;
  venue: string;
  isOnline: boolean;
  meetingUrl: string;
  visibility: 'public' | 'private';
  creatorId: number;
  rsvps: Map<number, 'going' | 'interested' | 'not_going'>;
  createdAt: Date;
}

interface MockMessage {
  id: number;
  conversationId: number;
  senderId: number;
  body: string;
  attachmentUrl: string;
  attachmentName: string;
  attachmentType: string;
  isDeleted: boolean;
  reactions: Array<{ userId: number; emoji: string }>;
  createdAt: Date;
}

interface MockConversation {
  id: number;
  isGroup: boolean;
  title: string;
  memberIds: number[];
  lastReadByUser: Map<number, number>;
  updatedAt: Date;
}

interface MockNotification {
  id: number;
  recipientId: number;
  actorId: number | null;
  type: string;
  entityType: string;
  entityId: number | null;
  message: string;
  isRead: boolean;
  createdAt: Date;
}

interface MockPlaylist {
  id: number;
  userId: number;
  title: string;
  description: string;
  visibility: string;
  postIds: number[];
  createdAt: Date;
}

interface MockRequest extends Request {
  mockUser?: MockUser | null;
  mockAuthSource?: 'bearer' | 'cookie' | null;
  mockCookieCsrfFailed?: boolean;
}

const IMG = {
  horizon: '/src/assets/images/cover_landscape_horizon_1796236544688.jpg',
  workspace: '/src/assets/images/cover_studio_workspace_1796236544804.jpg',
  hero: '/src/assets/images/kith_welcome_hero_1796236543581.jpg',
  camera: '/src/assets/images/marketplace_camera_vintage_1796236544700.jpg',
  chair: '/src/assets/images/marketplace_ergonomic_chair_1796236545317.jpg',
};

const minsAgo = (m: number) => new Date(Date.now() - m * 60_000);
const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000);
const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000);
const daysFromNow = (d: number, hour = 17) => {
  const dt = new Date(Date.now() + d * 86_400_000);
  dt.setHours(hour, 0, 0, 0);
  return dt;
};

const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
const ALLOWED_UPLOAD_MIME = new Map<string, { ext: string; kind: 'image' | 'video' | 'file' }>([
  ['image/jpeg', { ext: '.jpg', kind: 'image' }],
  ['image/png', { ext: '.png', kind: 'image' }],
  ['image/webp', { ext: '.webp', kind: 'image' }],
  ['image/gif', { ext: '.gif', kind: 'image' }],
  ['video/mp4', { ext: '.mp4', kind: 'video' }],
  ['video/webm', { ext: '.webm', kind: 'video' }],
  ['application/pdf', { ext: '.pdf', kind: 'file' }],
]);

export function registerDevMockRoutes(app: Express) {
  console.warn('[DEV MOCK] Using temporary in-memory mock data (delete src/server/devMockRoutes.ts or set DATABASE_URL for PostgreSQL).');

  const mockMediaDir = path.resolve(process.cwd(), 'public', 'mock-media');
  if (fs.existsSync(mockMediaDir)) {
    app.use('/mock-media', express.static(mockMediaDir, { acceptRanges: true, maxAge: '1d' }));
  }

  let seq = 100;
  const nextId = () => ++seq;

  const today = new Date();
  const todayDob = `1995-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

  // Seeded member accounts intentionally have empty passwordHash (register your own dev account to sign in).
  const users: MockUser[] = [
    {
      id: 1,
      uid: 'mock:maya',
      username: 'maya_chen',
      email: 'maya@example.com',
      passwordHash: '',
      firstName: 'Maya',
      lastName: 'Chen',
      bio: '35mm film photographer & product designer. Chasing coastal light and good pour-over.',
      avatarUrl: '',
      coverUrl: IMG.horizon,
      dateOfBirth: todayDob,
      location: 'Lisbon, Portugal',
      workplace: 'Northlight Studio',
      education: 'RISD',
      website: 'https://example.com/maya',
      role: 'user',
      status: 'active',
      emailVerified: true,
      privacyPosts: 'public',
      privacyFriendRequests: 'everyone',
      privacyFriendsList: 'public',
      privacySearchable: true,
      privacyComments: 'everyone',
      showOnlineStatus: true,
      notifyLikes: true,
      notifyComments: true,
      notifyFriendRequests: true,
      notifyMessages: true,
      isOnline: true,
      lastSeenAt: minsAgo(2),
      createdAt: daysAgo(240),
    },
    {
      id: 2,
      uid: 'mock:diego',
      username: 'diego_morales',
      email: 'diego@example.com',
      passwordHash: '',
      firstName: 'Diego',
      lastName: 'Morales',
      bio: 'Building calm workspace gear and weekend espresso rigs. Always swapping desk tips.',
      avatarUrl: '',
      coverUrl: IMG.workspace,
      dateOfBirth: '1992-04-18',
      location: 'Madrid, Spain',
      workplace: 'Taller Objeto',
      education: 'UPM',
      website: 'https://example.com/diego',
      role: 'user',
      status: 'active',
      emailVerified: true,
      privacyPosts: 'public',
      privacyFriendRequests: 'everyone',
      privacyFriendsList: 'public',
      privacySearchable: true,
      privacyComments: 'everyone',
      showOnlineStatus: true,
      notifyLikes: true,
      notifyComments: true,
      notifyFriendRequests: true,
      notifyMessages: true,
      isOnline: true,
      lastSeenAt: minsAgo(5),
      createdAt: daysAgo(195),
    },
    {
      id: 3,
      uid: 'mock:priya',
      username: 'priya_nair',
      email: 'priya@example.com',
      passwordHash: '',
      firstName: 'Priya',
      lastName: 'Nair',
      bio: 'Frontend engineer, sunrise runner, and curator of tiny indie music nights.',
      avatarUrl: '',
      coverUrl: IMG.hero,
      dateOfBirth: '1994-09-03',
      location: 'London, UK',
      workplace: 'Fieldwork Labs',
      education: 'UCL',
      website: '',
      role: 'user',
      status: 'active',
      emailVerified: true,
      privacyPosts: 'public',
      privacyFriendRequests: 'everyone',
      privacyFriendsList: 'public',
      privacySearchable: true,
      privacyComments: 'everyone',
      showOnlineStatus: true,
      notifyLikes: true,
      notifyComments: true,
      notifyFriendRequests: true,
      notifyMessages: true,
      isOnline: true,
      lastSeenAt: minsAgo(11),
      createdAt: daysAgo(170),
    },
    {
      id: 4,
      uid: 'mock:sam',
      username: 'sam_okafor',
      email: 'sam@example.com',
      passwordHash: '',
      firstName: 'Sam',
      lastName: 'Okafor',
      bio: 'Collecting classic rangefinders, restoring vintage bikes, and sketching city corners.',
      avatarUrl: '',
      coverUrl: IMG.camera,
      dateOfBirth: '1991-07-22',
      location: 'Bristol, UK',
      workplace: 'Harbour Print House',
      education: 'UWE Bristol',
      website: '',
      role: 'user',
      status: 'active',
      emailVerified: true,
      privacyPosts: 'public',
      privacyFriendRequests: 'everyone',
      privacyFriendsList: 'public',
      privacySearchable: true,
      privacyComments: 'everyone',
      showOnlineStatus: true,
      notifyLikes: true,
      notifyComments: true,
      notifyFriendRequests: true,
      notifyMessages: true,
      isOnline: false,
      lastSeenAt: hoursAgo(2),
      createdAt: daysAgo(140),
    },
    {
      id: 5,
      uid: 'mock:claire',
      username: 'claire_dubois',
      email: 'claire@example.com',
      passwordHash: '',
      firstName: 'Claire',
      lastName: 'Dubois',
      bio: 'Coffee writer & magazine editor at Roast & Press Journal.',
      avatarUrl: '',
      coverUrl: IMG.hero,
      dateOfBirth: '1993-11-12',
      location: 'Lyon, France',
      workplace: 'Roast & Press Journal',
      education: 'Sciences Po Lyon',
      website: 'https://example.com/roastandpress',
      role: 'user',
      status: 'active',
      emailVerified: true,
      privacyPosts: 'public',
      privacyFriendRequests: 'everyone',
      privacyFriendsList: 'public',
      privacySearchable: true,
      privacyComments: 'everyone',
      showOnlineStatus: true,
      notifyLikes: true,
      notifyComments: true,
      notifyFriendRequests: true,
      notifyMessages: true,
      isOnline: false,
      lastSeenAt: hoursAgo(4),
      createdAt: daysAgo(120),
    },
    {
      id: 6,
      uid: 'mock:kenji',
      username: 'kenji_takahashi',
      email: 'kenji@example.com',
      passwordHash: '',
      firstName: 'Kenji',
      lastName: 'Takahashi',
      bio: 'Sound designer & indie software maker sharing work-in-progress notes.',
      avatarUrl: '',
      coverUrl: IMG.workspace,
      dateOfBirth: '1990-02-28',
      location: 'Osaka, Japan',
      workplace: 'Koto Audio',
      education: 'Osaka University',
      website: '',
      role: 'user',
      status: 'active',
      emailVerified: true,
      privacyPosts: 'public',
      privacyFriendRequests: 'everyone',
      privacyFriendsList: 'public',
      privacySearchable: true,
      privacyComments: 'everyone',
      showOnlineStatus: false,
      notifyLikes: true,
      notifyComments: true,
      notifyFriendRequests: true,
      notifyMessages: true,
      isOnline: false,
      lastSeenAt: hoursAgo(9),
      createdAt: daysAgo(98),
    },
  ];

  const friendships: MockFriendship[] = [
    { requesterId: 1, addresseeId: 2, status: 'accepted', createdAt: daysAgo(90), updatedAt: daysAgo(90) },
    { requesterId: 1, addresseeId: 3, status: 'accepted', createdAt: daysAgo(80), updatedAt: daysAgo(80) },
    { requesterId: 1, addresseeId: 4, status: 'accepted', createdAt: daysAgo(70), updatedAt: daysAgo(70) },
    { requesterId: 2, addresseeId: 3, status: 'accepted', createdAt: daysAgo(60), updatedAt: daysAgo(60) },
    { requesterId: 2, addresseeId: 5, status: 'accepted', createdAt: daysAgo(45), updatedAt: daysAgo(45) },
    { requesterId: 3, addresseeId: 6, status: 'accepted', createdAt: daysAgo(30), updatedAt: daysAgo(30) },
  ];

  const blocks: Array<{ blockerId: number; blockedId: number }> = [];

  const groups: MockGroup[] = [
    {
      id: 1,
      name: 'Analog & Street Photography',
      slug: 'analog-street-photography',
      description: 'Share rolls, lens tests, darkroom notes, and local golden-hour photo walks.',
      privacy: 'public',
      coverUrl: IMG.camera,
      rules: 'Credit the photographer, share film stock when possible, and keep critiques constructive.',
      creatorId: 1,
      members: [
        { userId: 1, role: 'admin', status: 'active', createdAt: daysAgo(150) },
        { userId: 4, role: 'moderator', status: 'active', createdAt: daysAgo(120) },
        { userId: 2, role: 'member', status: 'active', createdAt: daysAgo(95) },
        { userId: 5, role: 'member', status: 'active', createdAt: daysAgo(40) },
      ],
      createdAt: daysAgo(150),
    },
    {
      id: 2,
      name: 'Remote Workspace Setups',
      slug: 'remote-workspace-setups',
      description: 'Clean desks, natural lighting ideas, chairs that save your back, and cable management wins.',
      privacy: 'public',
      coverUrl: IMG.workspace,
      rules: 'List your desk gear when posting photos so everyone can explore.',
      creatorId: 2,
      members: [
        { userId: 2, role: 'admin', status: 'active', createdAt: daysAgo(110) },
        { userId: 3, role: 'member', status: 'active', createdAt: daysAgo(85) },
        { userId: 6, role: 'member', status: 'active', createdAt: daysAgo(50) },
      ],
      createdAt: daysAgo(110),
    },
    {
      id: 3,
      name: 'Weekend Trail & Coast',
      slug: 'weekend-trail-coast',
      description: 'Routes, sunrise hikes, and relaxed weekend meetups near the water.',
      privacy: 'public',
      coverUrl: IMG.horizon,
      rules: 'Leave no trace and note trail difficulty when recommending a route.',
      creatorId: 3,
      members: [
        { userId: 3, role: 'admin', status: 'active', createdAt: daysAgo(88) },
        { userId: 1, role: 'member', status: 'active', createdAt: daysAgo(72) },
      ],
      createdAt: daysAgo(88),
    },
    {
      id: 4,
      name: 'Indie Builders Club',
      slug: 'indie-builders-club',
      description: 'Private demo circle for sharing Friday prototypes and honest product feedback.',
      privacy: 'private',
      coverUrl: IMG.hero,
      rules: 'Keep shared prototypes confidential inside the group.',
      creatorId: 6,
      members: [
        { userId: 6, role: 'admin', status: 'active', createdAt: daysAgo(64) },
        { userId: 3, role: 'member', status: 'active', createdAt: daysAgo(60) },
      ],
      createdAt: daysAgo(64),
    },
  ];

  const pages: MockPage[] = [
    {
      id: 1,
      name: 'Northlight Studio',
      slug: 'northlight-studio',
      category: 'creator',
      description: 'Editorial photography, brand design systems, and quiet visual essays from Lisbon.',
      avatarUrl: '',
      coverUrl: IMG.horizon,
      ownerId: 1,
      adminIds: new Set([1]),
      followerIds: new Set([1, 2, 3, 4, 5]),
      createdAt: daysAgo(200),
    },
    {
      id: 2,
      name: 'Roast & Press Journal',
      slug: 'roast-and-press-journal',
      category: 'community',
      description: 'Independent neighborhood coffee guides, brew recipes, and roaster interviews.',
      avatarUrl: '',
      coverUrl: IMG.hero,
      ownerId: 5,
      adminIds: new Set([5]),
      followerIds: new Set([5, 1, 2, 6]),
      createdAt: daysAgo(130),
    },
    {
      id: 3,
      name: 'Taller Objeto',
      slug: 'taller-objeto',
      category: 'business',
      description: 'Small-batch desk organizers, warm lighting, and ergonomic furniture built to last.',
      avatarUrl: '',
      coverUrl: IMG.workspace,
      ownerId: 2,
      adminIds: new Set([2]),
      followerIds: new Set([2, 3, 4]),
      createdAt: daysAgo(105),
    },
  ];

  const listings: MockListing[] = [
    {
      id: 1,
      sellerId: 4,
      title: 'Classic 35mm Rangefinder Camera + 50mm f/1.8',
      description: 'Recently CLA-serviced body, crisp shutter at all speeds, clean glass with light patina on the brass top plate. Includes leather strap.',
      priceCents: 32000,
      currency: 'USD',
      category: 'Electronics',
      condition: 'good',
      location: 'Bristol, UK',
      images: [IMG.camera],
      status: 'active',
      createdAt: hoursAgo(5),
    },
    {
      id: 2,
      sellerId: 2,
      title: 'Ergonomic Mesh Task Chair (Charcoal)',
      description: 'Adjustable lumbar support, breathable woven mesh, smooth quiet casters. Barely used in our sample studio for three months.',
      priceCents: 24500,
      currency: 'USD',
      category: 'Furniture',
      condition: 'like_new',
      location: 'Madrid, Spain',
      images: [IMG.chair],
      status: 'active',
      createdAt: daysAgo(1),
    },
    {
      id: 3,
      sellerId: 6,
      title: 'Solid Walnut Monitor Riser Shelf',
      description: '110cm desk shelf with matte oil finish and felt-lined steel legs. Fits dual laptops or an audio interface underneath.',
      priceCents: 11500,
      currency: 'USD',
      category: 'Furniture',
      condition: 'like_new',
      location: 'Osaka, Japan',
      images: [IMG.workspace],
      status: 'active',
      createdAt: daysAgo(2),
    },
    {
      id: 4,
      sellerId: 1,
      title: 'Signed A2 Archival Horizon Print (Edition of 20)',
      description: 'Printed on 310gsm cotton rag paper from a medium-format negative captured at dawn outside Sintra. Ships flat.',
      priceCents: 8500,
      currency: 'USD',
      category: 'Home',
      condition: 'new',
      location: 'Lisbon, Portugal',
      images: [IMG.horizon],
      status: 'active',
      createdAt: daysAgo(3),
    },
  ];

  const events: MockEvent[] = [
    {
      id: 1,
      title: 'Golden Hour Waterfront Photo Walk',
      description: 'Bring any camera (film, digital, or phone). We will loop along the promenade, grab espresso halfway, and compare favorite frames after sunset.',
      coverUrl: IMG.horizon,
      startTime: daysFromNow(2, 17),
      endTime: daysFromNow(2, 20),
      venue: 'Cais das Colunas, Lisbon',
      isOnline: false,
      meetingUrl: '',
      visibility: 'public',
      creatorId: 1,
      rsvps: new Map([
        [1, 'going'],
        [4, 'going'],
        [2, 'interested'],
        [5, 'going'],
      ]),
      createdAt: daysAgo(10),
    },
    {
      id: 2,
      title: 'Desk Lighting & Calm Workspace Q&A',
      description: 'Live studio walkthrough covering monitor glare fixes, warm bias lamps, microphone arms, and ergonomic seating adjustments.',
      coverUrl: IMG.workspace,
      startTime: daysFromNow(5, 18),
      endTime: daysFromNow(5, 19),
      venue: 'Livestream',
      isOnline: true,
      meetingUrl: 'https://example.com/events/workspace-qa',
      visibility: 'public',
      creatorId: 2,
      rsvps: new Map([
        [2, 'going'],
        [3, 'going'],
        [6, 'interested'],
      ]),
      createdAt: daysAgo(7),
    },
    {
      id: 3,
      title: 'Sunday Pour-Over & Vinyl Listening Session',
      description: 'Relaxed morning coffee tasting with two washed Ethiopian lots and acoustic records all afternoon. Friends welcome.',
      coverUrl: IMG.hero,
      startTime: daysFromNow(9, 11),
      endTime: daysFromNow(9, 14),
      venue: 'Courtyard Annex, Croix-Rousse',
      isOnline: false,
      meetingUrl: '',
      visibility: 'public',
      creatorId: 5,
      rsvps: new Map([
        [5, 'going'],
        [1, 'interested'],
        [3, 'interested'],
      ]),
      createdAt: daysAgo(4),
    },
  ];

  const posts: MockPost[] = [
    {
      id: 1,
      authorId: 1,
      groupId: null,
      pageId: 1,
      eventId: null,
      sharedPostId: null,
      postType: 'image',
      content: 'Caught twenty minutes of unreal clear light right before the fog rolled back over the ridge this morning. Worth setting the 5:30 alarm every single time. #photography #horizon #weekend',
      linkUrl: '',
      linkTitle: '',
      location: 'Sintra Coast, Portugal',
      audience: 'public',
      viewCount: 342,
      isDeleted: false,
      media: [
        {
          id: 1,
          url: IMG.horizon,
          thumbnailUrl: IMG.horizon,
          mediaType: 'image',
          caption: 'First light across the horizon',
          durationSec: 0,
          width: 1600,
          height: 900,
          allowDownloads: true,
          subtitles: [],
        },
      ],
      createdAt: minsAgo(28),
      updatedAt: minsAgo(28),
    },
    {
      id: 2,
      authorId: 2,
      groupId: 2,
      pageId: null,
      eventId: null,
      sharedPostId: null,
      postType: 'multi_image',
      content: 'Finally cleared the cables off the studio table and swapped in a lighter chair for winter daylight hours. Biggest upgrade was moving the desk perpendicular to the window instead of facing it. #workspace #design #setup',
      linkUrl: '',
      linkTitle: '',
      location: 'Madrid, Spain',
      audience: 'public',
      viewCount: 518,
      isDeleted: false,
      media: [
        {
          id: 2,
          url: IMG.workspace,
          thumbnailUrl: IMG.workspace,
          mediaType: 'image',
          caption: 'Morning light across the main desk',
          durationSec: 0,
          width: 1600,
          height: 900,
          allowDownloads: true,
          subtitles: [],
        },
        {
          id: 3,
          url: IMG.chair,
          thumbnailUrl: IMG.chair,
          mediaType: 'image',
          caption: 'New task chair setup',
          durationSec: 0,
          width: 1200,
          height: 900,
          allowDownloads: true,
          subtitles: [],
        },
      ],
      createdAt: hoursAgo(2),
      updatedAt: hoursAgo(2),
    },
    {
      id: 3,
      authorId: 3,
      groupId: null,
      pageId: null,
      eventId: null,
      sharedPostId: null,
      postType: 'text',
      content: 'Unpopular opinion or universal truth: the best weekend plan is having exactly one thing on the calendar and leaving the other 47 hours completely unplanned. Drop your favorite slow-Sunday ritual below. #community #weekend #coffee',
      linkUrl: '',
      linkTitle: '',
      location: 'London, UK',
      audience: 'public',
      viewCount: 289,
      isDeleted: false,
      media: [],
      createdAt: hoursAgo(4),
      updatedAt: hoursAgo(4),
    },
    {
      id: 4,
      authorId: 4,
      groupId: 1,
      pageId: null,
      eventId: null,
      sharedPostId: null,
      postType: 'image',
      content: 'Fresh back from cleaning and shutter calibration. Hard to beat the tactile click of an all-mechanical 35mm body on a rainy afternoon walk. #photography #analog #vintage',
      linkUrl: '',
      linkTitle: '',
      location: 'Bristol, UK',
      audience: 'public',
      viewCount: 410,
      isDeleted: false,
      media: [
        {
          id: 4,
          url: IMG.camera,
          thumbnailUrl: IMG.camera,
          mediaType: 'image',
          caption: 'All tuned up for the weekend roll',
          durationSec: 0,
          width: 1200,
          height: 900,
          allowDownloads: true,
          subtitles: [],
        },
      ],
      createdAt: hoursAgo(7),
      updatedAt: hoursAgo(7),
    },
    {
      id: 5,
      authorId: 5,
      groupId: null,
      pageId: 2,
      eventId: 3,
      sharedPostId: null,
      postType: 'image',
      content: 'This week in Roast & Press: why small neighborhood spots are bringing back communal wooden tables and phone-free reading corners. See you at Sunday’s listening session if you are in town! #coffee #community #music',
      linkUrl: '',
      linkTitle: '',
      location: 'Lyon, France',
      audience: 'public',
      viewCount: 604,
      isDeleted: false,
      media: [
        {
          id: 5,
          url: IMG.hero,
          thumbnailUrl: IMG.hero,
          mediaType: 'image',
          caption: 'Warm afternoon gathering',
          durationSec: 0,
          width: 1600,
          height: 1000,
          allowDownloads: true,
          subtitles: [],
        },
      ],
      createdAt: hoursAgo(13),
      updatedAt: hoursAgo(13),
    },
    {
      id: 6,
      authorId: 6,
      groupId: null,
      pageId: null,
      eventId: null,
      sharedPostId: 2,
      postType: 'shared',
      content: 'Turning my desk sideways to the window last autumn completely fixed screen glare on video calls too. Highly recommend trying this layout. #workspace #design',
      linkUrl: '',
      linkTitle: '',
      location: 'Osaka, Japan',
      audience: 'public',
      viewCount: 174,
      isDeleted: false,
      media: [],
      createdAt: daysAgo(1),
      updatedAt: daysAgo(1),
    },
    // ---- Temporary Mock Reels (4) ----
    {
      id: 7,
      authorId: 1,
      groupId: null,
      pageId: 1,
      eventId: null,
      sharedPostId: null,
      postType: 'video',
      content: 'Golden hour sweep over the cliffs before the coastal mist settled in. #reels #travel #sunrise',
      linkUrl: '',
      linkTitle: '',
      location: 'Sintra Coast, Portugal',
      audience: 'public',
      viewCount: 1840,
      isDeleted: false,
      media: [
        {
          id: 7,
          url: '/mock-media/reel_1.mp4',
          thumbnailUrl: '/mock-media/poster_horizon.jpg',
          mediaType: 'video',
          caption: 'reel',
          durationSec: 8,
          width: 540,
          height: 960,
          allowDownloads: true,
          subtitles: [],
        },
      ],
      createdAt: minsAgo(45),
      updatedAt: minsAgo(45),
    },
    {
      id: 8,
      authorId: 4,
      groupId: 1,
      pageId: null,
      eventId: null,
      sharedPostId: null,
      postType: 'video',
      content: 'Quick close-up of the calibrated 35mm rangefinder before heading out with fresh film. #reels #analog #camera',
      linkUrl: '',
      linkTitle: '',
      location: 'Bristol, UK',
      audience: 'public',
      viewCount: 1295,
      isDeleted: false,
      media: [
        {
          id: 8,
          url: '/mock-media/reel_2.mp4',
          thumbnailUrl: '/mock-media/poster_camera.jpg',
          mediaType: 'video',
          caption: 'reel',
          durationSec: 9,
          width: 540,
          height: 960,
          allowDownloads: true,
          subtitles: [],
        },
      ],
      createdAt: hoursAgo(3),
      updatedAt: hoursAgo(3),
    },
    {
      id: 9,
      authorId: 5,
      groupId: null,
      pageId: 2,
      eventId: null,
      sharedPostId: null,
      postType: 'video',
      content: 'Weekend espresso bar rush and warm vinyl acoustics at the corner table. #reels #coffee #vibes',
      linkUrl: '',
      linkTitle: '',
      location: 'Lyon, France',
      audience: 'public',
      viewCount: 2410,
      isDeleted: false,
      media: [
        {
          id: 9,
          url: '/mock-media/reel_3.mp4',
          thumbnailUrl: '/mock-media/poster_hero.jpg',
          mediaType: 'video',
          caption: 'reel',
          durationSec: 7,
          width: 540,
          height: 960,
          allowDownloads: true,
          subtitles: [],
        },
      ],
      createdAt: hoursAgo(6),
      updatedAt: hoursAgo(6),
    },
    {
      id: 10,
      authorId: 2,
      groupId: 2,
      pageId: null,
      eventId: null,
      sharedPostId: null,
      postType: 'video',
      content: 'Morning desk reset in 8 seconds — zero loose cables, pure daylight. #reels #workspace #minimal',
      linkUrl: '',
      linkTitle: '',
      location: 'Madrid, Spain',
      audience: 'public',
      viewCount: 3120,
      isDeleted: false,
      media: [
        {
          id: 10,
          url: '/mock-media/reel_4.mp4',
          thumbnailUrl: '/mock-media/poster_workspace.jpg',
          mediaType: 'video',
          caption: 'reel',
          durationSec: 8,
          width: 540,
          height: 960,
          allowDownloads: true,
          subtitles: [],
        },
      ],
      createdAt: hoursAgo(10),
      updatedAt: hoursAgo(10),
    },
    // ---- Temporary Mock Videos (5) ----
    {
      id: 11,
      authorId: 1,
      groupId: null,
      pageId: 1,
      eventId: null,
      sharedPostId: null,
      postType: 'video',
      content: 'Chasing First Light Along the Atlantic Ridge\nA short panoramic reel-free clip testing warm coastal daylight exposure across the cliffs. #video #landscape #filmmaking',
      linkUrl: '',
      linkTitle: '',
      location: 'Sintra Coast, Portugal',
      audience: 'public',
      viewCount: 4820,
      isDeleted: false,
      media: [
        {
          id: 11,
          url: '/mock-media/video_1.mp4',
          thumbnailUrl: '/mock-media/poster_horizon.jpg',
          mediaType: 'video',
          caption: 'video',
          durationSec: 10,
          width: 960,
          height: 540,
          allowDownloads: true,
          subtitles: [],
        },
      ],
      createdAt: minsAgo(75),
      updatedAt: minsAgo(75),
    },
    {
      id: 12,
      authorId: 2,
      groupId: 2,
      pageId: null,
      eventId: null,
      sharedPostId: null,
      postType: 'video',
      content: 'Minimalist Daylight Studio Tour 2026\nFull pan across the updated perpendicular desk setup, monitor spacing, and cable routing. #video #desksetup #design',
      linkUrl: '',
      linkTitle: '',
      location: 'Madrid, Spain',
      audience: 'public',
      viewCount: 6190,
      isDeleted: false,
      media: [
        {
          id: 12,
          url: '/mock-media/video_2.mp4',
          thumbnailUrl: '/mock-media/poster_workspace.jpg',
          mediaType: 'video',
          caption: 'video',
          durationSec: 12,
          width: 960,
          height: 540,
          allowDownloads: true,
          subtitles: [],
        },
      ],
      createdAt: hoursAgo(5),
      updatedAt: hoursAgo(5),
    },
    {
      id: 13,
      authorId: 4,
      groupId: 1,
      pageId: null,
      eventId: null,
      sharedPostId: null,
      postType: 'video',
      content: 'Inside a Vintage 35mm Shutter Calibration\nTaking a closer widescreen look at the freshly serviced body and lens mechanics. #video #photography #gear',
      linkUrl: '',
      linkTitle: '',
      location: 'Bristol, UK',
      audience: 'public',
      viewCount: 2740,
      isDeleted: false,
      media: [
        {
          id: 13,
          url: '/mock-media/video_3.mp4',
          thumbnailUrl: '/mock-media/poster_camera.jpg',
          mediaType: 'video',
          caption: 'video',
          durationSec: 9,
          width: 960,
          height: 540,
          allowDownloads: true,
          subtitles: [],
        },
      ],
      createdAt: hoursAgo(9),
      updatedAt: hoursAgo(9),
    },
    {
      id: 14,
      authorId: 5,
      groupId: null,
      pageId: 2,
      eventId: null,
      sharedPostId: null,
      postType: 'video',
      content: 'Sunday Afternoon Listening Session Highlights\nScenes from our community coffee table gathering with acoustic records spinning all afternoon. #video #community #music',
      linkUrl: '',
      linkTitle: '',
      location: 'Lyon, France',
      audience: 'public',
      viewCount: 3560,
      isDeleted: false,
      media: [
        {
          id: 14,
          url: '/mock-media/video_4.mp4',
          thumbnailUrl: '/mock-media/poster_hero.jpg',
          mediaType: 'video',
          caption: 'video',
          durationSec: 11,
          width: 960,
          height: 540,
          allowDownloads: true,
          subtitles: [],
        },
      ],
      createdAt: hoursAgo(16),
      updatedAt: hoursAgo(16),
    },
    {
      id: 15,
      authorId: 6,
      groupId: 2,
      pageId: null,
      eventId: null,
      sharedPostId: null,
      postType: 'video',
      content: 'Six-Month Ergonomic Chair Review\nHonest impressions on lumbar support, mesh breathability, and long editing sessions. #video #review #workspace',
      linkUrl: '',
      linkTitle: '',
      location: 'Osaka, Japan',
      audience: 'public',
      viewCount: 1980,
      isDeleted: false,
      media: [
        {
          id: 15,
          url: '/mock-media/video_5.mp4',
          thumbnailUrl: '/mock-media/poster_chair.jpg',
          mediaType: 'video',
          caption: 'video',
          durationSec: 10,
          width: 960,
          height: 540,
          allowDownloads: true,
          subtitles: [],
        },
      ],
      createdAt: hoursAgo(22),
      updatedAt: hoursAgo(22),
    },
  ];

  const reactions: MockReaction[] = [
    { postId: 1, userId: 2, type: 'love' },
    { postId: 1, userId: 3, type: 'wow' },
    { postId: 1, userId: 4, type: 'like' },
    { postId: 1, userId: 5, type: 'love' },
    { postId: 2, userId: 1, type: 'like' },
    { postId: 2, userId: 3, type: 'love' },
    { postId: 2, userId: 6, type: 'like' },
    { postId: 3, userId: 1, type: 'haha' },
    { postId: 3, userId: 2, type: 'like' },
    { postId: 3, userId: 5, type: 'care' },
    { postId: 4, userId: 1, type: 'love' },
    { postId: 4, userId: 2, type: 'wow' },
    { postId: 5, userId: 1, type: 'like' },
    { postId: 5, userId: 3, type: 'love' },
    { postId: 5, userId: 4, type: 'like' },
    { postId: 6, userId: 2, type: 'like' },
    { postId: 7, userId: 2, type: 'love' },
    { postId: 7, userId: 3, type: 'wow' },
    { postId: 7, userId: 4, type: 'love' },
    { postId: 7, userId: 6, type: 'like' },
    { postId: 8, userId: 1, type: 'love' },
    { postId: 8, userId: 5, type: 'like' },
    { postId: 9, userId: 1, type: 'love' },
    { postId: 9, userId: 2, type: 'care' },
    { postId: 9, userId: 3, type: 'love' },
    { postId: 10, userId: 1, type: 'like' },
    { postId: 10, userId: 4, type: 'wow' },
    { postId: 10, userId: 6, type: 'love' },
    { postId: 11, userId: 2, type: 'love' },
    { postId: 11, userId: 3, type: 'like' },
    { postId: 11, userId: 5, type: 'wow' },
    { postId: 12, userId: 1, type: 'love' },
    { postId: 12, userId: 4, type: 'like' },
    { postId: 12, userId: 6, type: 'love' },
    { postId: 13, userId: 1, type: 'like' },
    { postId: 13, userId: 2, type: 'love' },
    { postId: 14, userId: 3, type: 'love' },
    { postId: 14, userId: 6, type: 'like' },
    { postId: 15, userId: 2, type: 'like' },
    { postId: 15, userId: 4, type: 'like' },
  ];

  const comments: MockComment[] = [
    {
      id: 1,
      postId: 1,
      authorId: 4,
      parentId: null,
      content: 'The color gradient near the waterline is spotless. Was this shot on Portra or digital?',
      isDeleted: false,
      likedBy: new Set([1, 2]),
      createdAt: minsAgo(19),
      updatedAt: minsAgo(19),
    },
    {
      id: 2,
      postId: 1,
      authorId: 1,
      parentId: 1,
      content: 'Medium format film scanned warm—barely touched the shadows!',
      isDeleted: false,
      likedBy: new Set([4]),
      createdAt: minsAgo(12),
      updatedAt: minsAgo(12),
    },
    {
      id: 3,
      postId: 2,
      authorId: 3,
      parentId: null,
      content: 'That desk surface looks so calm. What lamp are you using on the left corner?',
      isDeleted: false,
      likedBy: new Set([2]),
      createdAt: hoursAgo(1),
      updatedAt: hoursAgo(1),
    },
    {
      id: 4,
      postId: 3,
      authorId: 5,
      parentId: null,
      content: 'Farmers market before 9am, fresh pastry, then zero notifications until noon.',
      isDeleted: false,
      likedBy: new Set([1, 3, 6]),
      createdAt: hoursAgo(3),
      updatedAt: hoursAgo(3),
    },
    {
      id: 5,
      postId: 4,
      authorId: 1,
      parentId: null,
      content: 'Bring it along to the waterfront walk on Sunday!',
      isDeleted: false,
      likedBy: new Set([4]),
      createdAt: hoursAgo(5),
      updatedAt: hoursAgo(5),
    },
    {
      id: 6,
      postId: 7,
      authorId: 2,
      parentId: null,
      content: 'So smooth in vertical view — those sunrise tones pop right away.',
      isDeleted: false,
      likedBy: new Set([1, 3]),
      createdAt: minsAgo(22),
      updatedAt: minsAgo(22),
    },
    {
      id: 7,
      postId: 9,
      authorId: 3,
      parentId: null,
      content: 'Saving a seat near the turntable next weekend.',
      isDeleted: false,
      likedBy: new Set([5]),
      createdAt: hoursAgo(4),
      updatedAt: hoursAgo(4),
    },
    {
      id: 8,
      postId: 11,
      authorId: 4,
      parentId: null,
      content: 'Super crisp horizon pan. Great dynamic range on the water.',
      isDeleted: false,
      likedBy: new Set([1]),
      createdAt: minsAgo(50),
      updatedAt: minsAgo(50),
    },
    {
      id: 9,
      postId: 12,
      authorId: 6,
      parentId: null,
      content: 'The side-lit monitor position makes a huge difference.',
      isDeleted: false,
      likedBy: new Set([2]),
      createdAt: hoursAgo(3),
      updatedAt: hoursAgo(3),
    },
  ];

  const stories: MockStory[] = [
    {
      id: 1,
      authorId: 1,
      mediaUrl: IMG.horizon,
      mediaType: 'image',
      caption: 'Dawn fog clearing out fast',
      textOverlay: '6:02 AM coast check',
      bgColor: '#0F172A',
      privacy: 'public',
      viewers: new Map([[2, minsAgo(25)], [3, minsAgo(10)]]),
      expiresAt: daysFromNow(1),
      createdAt: hoursAgo(1),
    },
    {
      id: 2,
      authorId: 2,
      mediaUrl: IMG.workspace,
      mediaType: 'image',
      caption: 'Fresh desk reset complete',
      textOverlay: 'Clean slate Friday',
      bgColor: '#1E293B',
      privacy: 'public',
      viewers: new Map([[1, hoursAgo(1)]]),
      expiresAt: daysFromNow(1),
      createdAt: hoursAgo(3),
    },
    {
      id: 3,
      authorId: 3,
      mediaUrl: '',
      mediaType: 'text',
      caption: '',
      textOverlay: 'Drop a track you have had on repeat all week',
      bgColor: '#0866FF',
      privacy: 'public',
      viewers: new Map([[1, hoursAgo(2)], [6, minsAgo(40)]]),
      expiresAt: daysFromNow(1),
      createdAt: hoursAgo(4),
    },
    {
      id: 4,
      authorId: 4,
      mediaUrl: IMG.camera,
      mediaType: 'image',
      caption: 'Fresh roll loaded',
      textOverlay: 'Testing 400 ISO',
      bgColor: '#27272A',
      privacy: 'public',
      viewers: new Map(),
      expiresAt: daysFromNow(1),
      createdAt: hoursAgo(6),
    },
    {
      id: 5,
      authorId: 5,
      mediaUrl: IMG.hero,
      mediaType: 'image',
      caption: 'Sunday tasting lineup',
      textOverlay: 'Doors open at 11',
      bgColor: '#7C2D12',
      privacy: 'public',
      viewers: new Map([[3, hoursAgo(3)]]),
      expiresAt: daysFromNow(1),
      createdAt: hoursAgo(8),
    },
  ];

  const savedByUser = new Map<number, Set<number>>();
  const hiddenByUser = new Map<number, Set<number>>();
  const draftsByUser = new Map<number, Record<string, unknown>>();
  const recentSearchesByUser = new Map<number, string[]>();
  const preferencesByUser = new Map<number, Record<string, unknown>>();
  const conversations: MockConversation[] = [];
  const messages: MockMessage[] = [];
  const notifications: MockNotification[] = [];
  const playlists: MockPlaylist[] = [];
  const watchHistoryByUser = new Map<number, Array<{ postId: number; progressSec: number; durationSec: number; updatedAt: Date }>>();
  const downloadsByUser = new Map<number, Array<{ postId: number; status: string; progress: number; updatedAt: Date }>>();

  // ---------------- HELPERS ----------------
  const findUser = (id: number) => users.find((u) => u.id === id && u.status === 'active');

  const toPublicUser = (u: MockUser) => ({
    id: u.id,
    username: u.username,
    firstName: u.firstName,
    lastName: u.lastName,
    fullName: `${u.firstName} ${u.lastName}`.trim() || u.username,
    avatarUrl: u.avatarUrl,
    coverUrl: u.coverUrl,
    bio: u.bio,
    role: u.role,
    isOnline: u.showOnlineStatus ? u.isOnline : false,
    lastSeenAt: u.showOnlineStatus ? u.lastSeenAt.toISOString() : '',
  });

  const toSelfUser = (u: MockUser) => ({
    id: u.id,
    uid: u.uid,
    username: u.username,
    email: u.email,
    firstName: u.firstName,
    lastName: u.lastName,
    fullName: `${u.firstName} ${u.lastName}`.trim() || u.username,
    bio: u.bio,
    avatarUrl: u.avatarUrl,
    coverUrl: u.coverUrl,
    dateOfBirth: u.dateOfBirth,
    location: u.location,
    workplace: u.workplace,
    education: u.education,
    website: u.website,
    role: u.role,
    isMainAdmin: u.role === 'super_admin',
    permissions: u.role === 'super_admin' ? [...ADMIN_PERMISSIONS] : [],
    roleLabel: u.role === 'super_admin' ? 'Main Admin' : 'Member',
    status: u.status,
    emailVerified: u.emailVerified,
    privacyPosts: u.privacyPosts,
    privacyFriendRequests: u.privacyFriendRequests,
    privacyFriendsList: u.privacyFriendsList,
    privacySearchable: u.privacySearchable,
    privacyComments: u.privacyComments,
    showOnlineStatus: u.showOnlineStatus,
    notifyLikes: u.notifyLikes,
    notifyComments: u.notifyComments,
    notifyFriendRequests: u.notifyFriendRequests,
    notifyMessages: u.notifyMessages,
    createdAt: u.createdAt.toISOString(),
  });

  const getFriendIds = (userId: number) => {
    const set = new Set<number>();
    for (const f of friendships) {
      if (f.status !== 'accepted') continue;
      if (f.requesterId === userId) set.add(f.addresseeId);
      if (f.addresseeId === userId) set.add(f.requesterId);
    }
    return set;
  };

  const getBlockedIds = (userId: number) => {
    const set = new Set<number>();
    for (const b of blocks) {
      if (b.blockerId === userId) set.add(b.blockedId);
      if (b.blockedId === userId) set.add(b.blockerId);
    }
    return set;
  };

  const getFollowStatus = (viewerId: number | null, targetId: number): FollowStatus => {
    if (!viewerId) return 'none';
    if (viewerId === targetId) return 'self';
    const rel = friendships.find(
      (f) =>
        (f.requesterId === viewerId && f.addresseeId === targetId) ||
        (f.requesterId === targetId && f.addresseeId === viewerId)
    );
    if (!rel) return 'none';
    if (rel.status === 'accepted') return 'friends';
    return rel.requesterId === viewerId ? 'outgoing' : 'incoming';
  };

  const getFollowerCount = (userId: number) =>
    friendships.filter(
      (f) =>
        (f.status === 'accepted' && (f.requesterId === userId || f.addresseeId === userId)) ||
        (f.status === 'pending' && f.addresseeId === userId)
    ).length;

  const hydratePost = (p: MockPost, viewerId: number | null, depth = 0): Record<string, unknown> => {
    const author = findUser(p.authorId);
    const postReacts = reactions.filter((r) => r.postId === p.id);
    const reactionCounts: Record<string, number> = {};
    let myReaction: string | null = null;
    for (const r of postReacts) {
      reactionCounts[r.type] = (reactionCounts[r.type] || 0) + 1;
      if (viewerId && r.userId === viewerId) myReaction = r.type;
    }
    const group = p.groupId ? groups.find((g) => g.id === p.groupId) : null;
    const page = p.pageId ? pages.find((pg) => pg.id === p.pageId) : null;
    const shared =
      depth === 0 && p.sharedPostId
        ? posts.find((sp) => sp.id === p.sharedPostId && !sp.isDeleted) || null
        : null;

    return {
      id: p.id,
      authorId: p.authorId,
      author: author
        ? {
            ...toPublicUser(author),
            friendshipStatus: getFollowStatus(viewerId, author.id),
            followerCount: getFollowerCount(author.id),
          }
        : {
            id: p.authorId,
            username: 'member',
            firstName: 'jabutefy',
            lastName: 'Member',
            fullName: 'jabutefy Member',
            avatarUrl: '',
            coverUrl: '',
            bio: '',
            role: 'user',
            isOnline: false,
            lastSeenAt: '',
            friendshipStatus: 'none',
            followerCount: 0,
          },
      groupId: p.groupId,
      groupName: group?.name || null,
      pageId: p.pageId,
      pageName: page?.name || null,
      eventId: p.eventId,
      sharedPostId: p.sharedPostId,
      sharedPost: shared ? hydratePost(shared, viewerId, 1) : null,
      postType: p.postType,
      content: p.content,
      linkUrl: p.linkUrl,
      linkTitle: p.linkTitle,
      location: p.location,
      audience: p.audience,
      viewCount: p.viewCount,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
      media: p.media,
      reactionCounts,
      totalReactions: postReacts.length,
      myReaction,
      commentCount: comments.filter((c) => c.postId === p.id && !c.isDeleted).length,
      isSaved: viewerId ? Boolean(savedByUser.get(viewerId)?.has(p.id)) : false,
    };
  };

  const canSeePost = (p: MockPost, viewerId: number | null) => {
    if (p.isDeleted) return false;
    if (viewerId && hiddenByUser.get(viewerId)?.has(p.id)) return false;
    if (viewerId && getBlockedIds(viewerId).has(p.authorId)) return false;
    if (viewerId === p.authorId) return true;
    if (p.groupId) {
      const grp = groups.find((g) => g.id === p.groupId);
      if (grp?.privacy === 'private') {
        return Boolean(viewerId && grp.members.some((m) => m.userId === viewerId && m.status === 'active'));
      }
    }
    if (p.audience === 'only_me') return false;
    if (p.audience === 'friends') return Boolean(viewerId && getFriendIds(viewerId).has(p.authorId));
    return true;
  };

  const seedStarterGraphForUser = (newUser: MockUser) => {
    friendships.push(
      { requesterId: 1, addresseeId: newUser.id, status: 'accepted', createdAt: daysAgo(12), updatedAt: daysAgo(12) },
      { requesterId: 2, addresseeId: newUser.id, status: 'accepted', createdAt: daysAgo(8), updatedAt: daysAgo(8) },
      { requesterId: 3, addresseeId: newUser.id, status: 'accepted', createdAt: daysAgo(5), updatedAt: daysAgo(5) },
      { requesterId: 4, addresseeId: newUser.id, status: 'pending', createdAt: hoursAgo(2), updatedAt: hoursAgo(2) }
    );
    groups[0].members.push({ userId: newUser.id, role: 'member', status: 'active', createdAt: daysAgo(6) });
    groups[1].members.push({ userId: newUser.id, role: 'member', status: 'active', createdAt: daysAgo(3) });
    events[0].rsvps.set(newUser.id, 'interested');
    savedByUser.set(newUser.id, new Set([1, 2]));
    recentSearchesByUser.set(newUser.id, ['photography', 'workspace', 'coffee']);

    const dmId = nextId();
    const m1 = nextId();
    const m2 = nextId();
    conversations.unshift({
      id: dmId,
      isGroup: false,
      title: '',
      memberIds: [1, newUser.id],
      lastReadByUser: new Map([[1, m2]]),
      updatedAt: minsAgo(14),
    });
    messages.push(
      {
        id: m1,
        conversationId: dmId,
        senderId: 1,
        body: `Hey ${newUser.firstName}! Welcome to the dev sandbox—feel free to test posts, messages, and groups here.`,
        attachmentUrl: '',
        attachmentName: '',
        attachmentType: '',
        isDeleted: false,
        reactions: [],
        createdAt: minsAgo(16),
      },
      {
        id: m2,
        conversationId: dmId,
        senderId: 1,
        body: 'Are you joining the golden hour photo walk this weekend?',
        attachmentUrl: '',
        attachmentName: '',
        attachmentType: '',
        isDeleted: false,
        reactions: [],
        createdAt: minsAgo(14),
      }
    );

    const groupChatId = nextId();
    const gm1 = nextId();
    conversations.push({
      id: groupChatId,
      isGroup: true,
      title: 'Weekend Plans',
      memberIds: [1, 2, 3, newUser.id],
      lastReadByUser: new Map([[2, gm1]]),
      updatedAt: hoursAgo(1),
    });
    messages.push({
      id: gm1,
      conversationId: groupChatId,
      senderId: 2,
      body: 'Dropped the new studio setup photos in Remote Workspace Setups!',
      attachmentUrl: '',
      attachmentName: '',
      attachmentType: '',
      isDeleted: false,
      reactions: [{ userId: 3, emoji: '👍' }],
      createdAt: hoursAgo(1),
    });

    notifications.unshift(
      {
        id: nextId(),
        recipientId: newUser.id,
        actorId: 4,
        type: 'friend_request',
        entityType: 'user',
        entityId: 4,
        message: 'Sam Okafor sent you a friend request',
        isRead: false,
        createdAt: hoursAgo(2),
      },
      {
        id: nextId(),
        recipientId: newUser.id,
        actorId: 1,
        type: 'event',
        entityType: 'event',
        entityId: 1,
        message: 'Maya Chen invited you to Golden Hour Waterfront Photo Walk',
        isRead: false,
        createdAt: hoursAgo(3),
      },
      {
        id: nextId(),
        recipientId: newUser.id,
        actorId: 2,
        type: 'group',
        entityType: 'post',
        entityId: 2,
        message: 'Diego Morales shared new photos in Remote Workspace Setups',
        isRead: true,
        createdAt: hoursAgo(4),
      }
    );
  };

  setMockUserResolver((userId, uid) => {
    const u = users.find((candidate) => candidate.id === userId && candidate.uid === uid && candidate.status === 'active');
    if (!u) return null;
    return {
      ...u,
      updatedAt: u.lastSeenAt,
    } as unknown as DbUser;
  });

  const attachMockUser = (req: MockRequest, res: Response, next: NextFunction) => {
    const { token, source } = extractAuthToken(req);
    req.mockAuthSource = source;
    if (token) {
      const payload = verifySessionToken(token);
      if (payload) {
        const matched = findUser(payload.userId);
        if (matched && matched.uid === payload.uid) {
          req.mockUser = matched;
          req.mockUser.lastSeenAt = new Date();
          req.mockUser.isOnline = true;
          if (source === 'cookie' && !verifyCookieCsrf(req)) {
            req.mockCookieCsrfFailed = true;
          }
        }
      } else if (source === 'cookie') {
        clearSessionCookie(res);
      }
    }
    next();
  };

  const requireMockAuth = (req: MockRequest, res: Response, next: NextFunction) => {
    if (req.mockCookieCsrfFailed) {
      return res.status(403).json({ error: 'Cross-site request blocked' });
    }
    if (!req.mockUser) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    next();
  };

  app.use('/api', attachMockUser);

  // ---------------- AUTH ----------------
  app.get('/api/auth/providers', (_req, res) => {
    const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
    const supabaseAnon = (
      process.env.SUPABASE_ANON_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY ||
      process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
      ''
    ).trim();
    return res.json({
      googleEnabled: Boolean(supabaseUrl && supabaseAnon),
      mockMode: true,
    });
  });

  app.get('/api/auth/session', (req: MockRequest, res) => {
    if (!req.mockUser) {
      return res.json({ authenticated: false, token: null, user: null });
    }
    const token = signSessionToken(req.mockUser.id, req.mockUser.uid);
    return res.json({
      authenticated: true,
      token,
      user: toSelfUser(req.mockUser),
    });
  });

  app.post('/api/auth/logout', (_req, res) => {
    clearSessionCookie(res);
    return res.json({ success: true });
  });

  app.get('/api/auth/check-username', (req, res) => {
    const username = String(req.query.username || '').trim().toLowerCase();
    if (!/^[a-z0-9_]{3,30}$/.test(username)) {
      return res.json({ available: false, reason: 'Use 3–30 letters, numbers, or underscores' });
    }
    const taken = users.some((u) => u.username.toLowerCase() === username);
    return res.json({ available: !taken });
  });

  app.post('/api/auth/register', (req, res) => {
    const schema = z.object({
      email: z.string().email().max(180),
      password: z.string().min(8).max(128),
      username: z
        .string()
        .min(3)
        .max(30)
        .regex(/^[a-zA-Z0-9_]+$/, 'Username may only contain letters, numbers, and underscores'),
      firstName: z.string().min(1).max(60),
      lastName: z.string().max(60).optional().default(''),
      dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data' });
    }
    const email = parsed.data.email.trim().toLowerCase();
    const username = parsed.data.username.trim().toLowerCase();
    if (users.some((u) => u.email.toLowerCase() === email)) {
      return res.status(409).json({ error: 'Email is already registered' });
    }
    if (users.some((u) => u.username.toLowerCase() === username)) {
      return res.status(409).json({ error: 'Username is already taken' });
    }
    const now = new Date();
    const created: MockUser = {
      id: nextId(),
      uid: `mock:${crypto.randomUUID()}`,
      username,
      email,
      passwordHash: hashPassword(parsed.data.password),
      firstName: parsed.data.firstName.trim(),
      lastName: parsed.data.lastName.trim(),
      bio: 'Exploring jabutefy in local development mode.',
      avatarUrl: '',
      coverUrl: IMG.hero,
      dateOfBirth: parsed.data.dateOfBirth ?? null,
      location: '',
      workplace: '',
      education: '',
      website: '',
      role: 'user',
      status: 'active',
      emailVerified: true,
      privacyPosts: 'public',
      privacyFriendRequests: 'everyone',
      privacyFriendsList: 'public',
      privacySearchable: true,
      privacyComments: 'everyone',
      showOnlineStatus: true,
      notifyLikes: true,
      notifyComments: true,
      notifyFriendRequests: true,
      notifyMessages: true,
      isOnline: true,
      lastSeenAt: now,
      createdAt: now,
    };
    users.push(created);
    seedStarterGraphForUser(created);
    const token = signSessionToken(created.id, created.uid);
    setSessionCookie(res, token);
    return res.status(201).json({ token, user: toSelfUser(created) });
  });

  app.post('/api/auth/login', (req, res) => {
    const schema = z.object({
      identifier: z.string().min(1).max(180),
      password: z.string().min(1).max(128),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Valid email or username and password are required' });
    }
    const identifier = parsed.data.identifier.trim().toLowerCase();
    const found = users.find(
      (u) => u.email.toLowerCase() === identifier || u.username.toLowerCase() === identifier
    );
    if (!found || !found.passwordHash || !verifyPassword(parsed.data.password, found.passwordHash)) {
      return res.status(401).json({
        error: 'Invalid credentials. In preview mode, please create a new account to sign in.',
      });
    }
    if (found.status === 'suspended') {
      return res.status(403).json({ error: 'Your account has been suspended' });
    }
    if (found.status === 'deleted') {
      return res.status(403).json({ error: 'This account has been deactivated' });
    }
    found.isOnline = true;
    found.lastSeenAt = new Date();
    const token = signSessionToken(found.id, found.uid);
    setSessionCookie(res, token);
    return res.json({ token, user: toSelfUser(found) });
  });

  app.get('/api/auth/me', requireMockAuth, (req: MockRequest, res) => {
    return res.json({ user: toSelfUser(req.mockUser!) });
  });

  app.patch('/api/auth/me', requireMockAuth, (req: MockRequest, res) => {
    const me = req.mockUser!;
    const schema = z.object({
      firstName: z.string().min(1).max(60).optional(),
      lastName: z.string().max(60).optional(),
      bio: z.string().max(500).optional(),
      avatarUrl: z.string().max(500).refine(isSafeMediaOrHttpUrl, 'Invalid avatar URL').optional(),
      coverUrl: z.string().max(500).refine(isSafeMediaOrHttpUrl, 'Invalid cover URL').optional(),
      dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
      location: z.string().max(120).optional(),
      workplace: z.string().max(120).optional(),
      education: z.string().max(120).optional(),
      website: z.string().max(200).refine(isSafeMediaOrHttpUrl, 'Invalid website URL').optional(),
      privacyPosts: z.enum(['public', 'friends', 'only_me']).optional(),
      privacyFriendRequests: z.enum(['everyone', 'friends_of_friends']).optional(),
      privacyFriendsList: z.enum(['public', 'friends', 'only_me']).optional(),
      privacySearchable: z.boolean().optional(),
      privacyComments: z.enum(['everyone', 'friends']).optional(),
      showOnlineStatus: z.boolean().optional(),
      notifyLikes: z.boolean().optional(),
      notifyComments: z.boolean().optional(),
      notifyFriendRequests: z.boolean().optional(),
      notifyMessages: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid profile update' });
    }
    Object.assign(me, parsed.data);
    return res.json({ user: toSelfUser(me) });
  });

  app.post('/api/auth/verify-email', requireMockAuth, (req: MockRequest, res) => {
    req.mockUser!.emailVerified = true;
    return res.json({ user: toSelfUser(req.mockUser!) });
  });

  app.post('/api/auth/change-password', requireMockAuth, (req: MockRequest, res) => {
    const me = req.mockUser!;
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');
    if (newPassword.length < 8) {
      return res.status(400).json({ error: 'New password must be at least 8 characters' });
    }
    if (me.passwordHash && !verifyPassword(currentPassword, me.passwordHash)) {
      return res.status(400).json({ error: 'Current password is incorrect' });
    }
    me.passwordHash = hashPassword(newPassword);
    return res.json({ success: true });
  });

  app.delete('/api/auth/me', requireMockAuth, (req: MockRequest, res) => {
    req.mockUser!.status = 'deleted';
    clearSessionCookie(res);
    return res.json({ success: true });
  });

  app.get('/api/auth/preferences', requireMockAuth, (req: MockRequest, res) => {
    return res.json({ preferences: preferencesByUser.get(req.mockUser!.id) || {} });
  });

  app.patch('/api/auth/preferences', requireMockAuth, (req: MockRequest, res) => {
    const merged = {
      ...(preferencesByUser.get(req.mockUser!.id) || {}),
      ...((req.body && typeof req.body === 'object') ? req.body : {}),
    };
    preferencesByUser.set(req.mockUser!.id, merged);
    return res.json({ preferences: merged });
  });

  // ---------------- MEDIA UPLOAD (LOCAL DEV) ----------------
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  const upload = multer({
    storage: multer.diskStorage({
      destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
      filename: (_req, file, cb) => {
        const meta = ALLOWED_UPLOAD_MIME.get(file.mimetype);
        cb(null, `dev_${Date.now()}_${crypto.randomBytes(6).toString('hex')}${meta?.ext || ''}`);
      },
    }),
    limits: { fileSize: 25 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => cb(null, ALLOWED_UPLOAD_MIME.has(file.mimetype)),
  });

  app.get('/api/media/status', requireMockAuth, (_req, res) => {
    return res.json({ storageProvider: 'local', r2Configured: false, directUpload: false });
  });

  app.post('/api/media/upload', requireMockAuth, upload.single('file'), (req, res) => {
    const file = req.file;
    if (!file) return res.status(400).json({ error: 'Unsupported or missing file' });
    const meta = ALLOWED_UPLOAD_MIME.get(file.mimetype);
    if (!meta) return res.status(400).json({ error: 'Unsupported file type' });
    return res.status(201).json({
      id: nextId(),
      kind: meta.kind,
      url: `/api/media/file/${file.filename}`,
      mimeType: file.mimetype,
      sizeBytes: file.size,
      storageProvider: 'local',
    });
  });

  app.get('/api/media/file/:key', (req, res) => {
    const key = path.basename(req.params.key || '');
    if (!key || !/^[a-zA-Z0-9._-]+$/.test(key)) return res.status(400).end();
    const resolved = path.resolve(UPLOADS_DIR, key);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
      return res.status(404).end();
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.sendFile(resolved);
  });

  // ---------------- USERS & FRIENDS ----------------
  app.get('/api/users/suggestions', (req: MockRequest, res) => {
    const me = req.mockUser || null;
    const myFriends = me ? getFriendIds(me.id) : new Set<number>();
    const blocked = me ? getBlockedIds(me.id) : new Set<number>();
    const related = new Set<number>(me ? [me.id] : []);
    if (me) {
      for (const f of friendships) {
        if (f.status === 'accepted') {
          if (f.requesterId === me.id) related.add(f.addresseeId);
          if (f.addresseeId === me.id) related.add(f.requesterId);
        } else if (f.status === 'pending' && f.requesterId === me.id) {
          related.add(f.addresseeId);
        }
      }
    }
    const suggestions = users
      .filter((u) => u.status === 'active' && !related.has(u.id) && !blocked.has(u.id))
      .slice(0, 12)
      .map((u) => {
        const theirs = getFriendIds(u.id);
        const mutualUsers: Array<{ id: number; fullName: string; avatarUrl: string }> = [];
        let mutualCount = 0;
        if (me) {
          for (const id of theirs) {
            if (myFriends.has(id)) {
              mutualCount++;
              if (mutualUsers.length < 2) {
                const mu = findUser(id);
                if (mu) {
                  mutualUsers.push({
                    id: mu.id,
                    fullName: `${mu.firstName} ${mu.lastName}`.trim() || mu.username,
                    avatarUrl: mu.avatarUrl,
                  });
                }
              }
            }
          }
        }
        return {
          ...toPublicUser(u),
          mutualCount,
          mutualAvatars: mutualUsers,
          followerCount: getFollowerCount(u.id),
        };
      });
    return res.json({ suggestions });
  });

  app.get('/api/users/birthdays', requireMockAuth, (req: MockRequest, res) => {
    const myFriends = getFriendIds(req.mockUser!.id);
    const m = today.getMonth() + 1;
    const d = today.getDate();
    const birthdays = users
      .filter((u) => myFriends.has(u.id) && u.dateOfBirth)
      .filter((u) => {
        const parts = u.dateOfBirth!.split('-').map(Number);
        return parts[1] === m && Math.abs(parts[2] - d) <= 7;
      })
      .map((u) => {
        const parts = u.dateOfBirth!.split('-').map(Number);
        return { ...toPublicUser(u), dateOfBirth: u.dateOfBirth, isToday: parts[1] === m && parts[2] === d };
      });
    return res.json({ birthdays });
  });

  app.get('/api/users/:username', (req: MockRequest, res) => {
    const username = String(req.params.username || '').trim().toLowerCase();
    const target = users.find((u) => u.username.toLowerCase() === username && u.status === 'active');
    if (!target) return res.status(404).json({ error: 'User not found' });
    const viewerId = req.mockUser?.id ?? null;
    const targetFriends = getFriendIds(target.id);
    const viewerFriends = viewerId ? getFriendIds(viewerId) : new Set<number>();
    let mutualCount = 0;
    if (viewerId && viewerId !== target.id) {
      for (const id of targetFriends) if (viewerFriends.has(id)) mutualCount++;
    }
    return res.json({
      profile: {
        ...toPublicUser(target),
        location: target.location,
        workplace: target.workplace,
        education: target.education,
        website: target.website,
        joinedAt: target.createdAt.toISOString(),
        friendsCount: targetFriends.size,
        followerCount: getFollowerCount(target.id),
        mutualCount,
        friendshipStatus: getFollowStatus(viewerId, target.id),
        canViewFriends: true,
        canSendFriendRequest: true,
      },
      friends: Array.from(targetFriends)
        .map((id) => findUser(id))
        .filter((u): u is MockUser => Boolean(u))
        .map(toPublicUser),
    });
  });

  app.get('/api/friends', requireMockAuth, (req: MockRequest, res) => {
    const me = req.mockUser!;
    const blocked = getBlockedIds(me.id);
    const friendsList: ReturnType<typeof toPublicUser>[] = [];
    const incoming: Array<ReturnType<typeof toPublicUser> & { requestedAt: string }> = [];
    const outgoing: Array<ReturnType<typeof toPublicUser> & { requestedAt: string }> = [];
    for (const rel of friendships) {
      if (rel.requesterId !== me.id && rel.addresseeId !== me.id) continue;
      const otherId = rel.requesterId === me.id ? rel.addresseeId : rel.requesterId;
      if (blocked.has(otherId)) continue;
      const other = findUser(otherId);
      if (!other) continue;
      if (rel.status === 'accepted') friendsList.push(toPublicUser(other));
      else if (rel.addresseeId === me.id) incoming.push({ ...toPublicUser(other), requestedAt: rel.createdAt.toISOString() });
      else outgoing.push({ ...toPublicUser(other), requestedAt: rel.createdAt.toISOString() });
    }
    return res.json({ friends: friendsList, incoming, outgoing });
  });

  app.post('/api/friends/request', requireMockAuth, (req: MockRequest, res) => {
    const me = req.mockUser!;
    const targetUserId = Number(req.body?.targetUserId);
    if (!Number.isInteger(targetUserId) || targetUserId === me.id || !findUser(targetUserId)) {
      return res.status(400).json({ error: 'Invalid target user' });
    }
    const existing = friendships.find(
      (f) =>
        (f.requesterId === me.id && f.addresseeId === targetUserId) ||
        (f.requesterId === targetUserId && f.addresseeId === me.id)
    );
    if (existing) {
      if (existing.status === 'pending' && existing.requesterId === targetUserId) {
        existing.status = 'accepted';
        existing.updatedAt = new Date();
        return res.json({ status: 'friends' });
      }
      return res.json({ status: existing.status === 'accepted' ? 'friends' : 'outgoing' });
    }
    const now = new Date();
    friendships.push({ requesterId: me.id, addresseeId: targetUserId, status: 'pending', createdAt: now, updatedAt: now });
    return res.status(201).json({ status: 'outgoing' });
  });

  app.post('/api/friends/respond', requireMockAuth, (req: MockRequest, res) => {
    const me = req.mockUser!;
    const requesterId = Number(req.body?.requesterId);
    const action = req.body?.action;
    if (!Number.isInteger(requesterId) || (action !== 'accept' && action !== 'reject')) {
      return res.status(400).json({ error: 'Invalid response payload' });
    }
    const idx = friendships.findIndex(
      (f) => f.requesterId === requesterId && f.addresseeId === me.id && f.status === 'pending'
    );
    if (idx === -1) return res.status(404).json({ error: 'Friend request not found' });
    if (action === 'accept') {
      friendships[idx].status = 'accepted';
      friendships[idx].updatedAt = new Date();
      return res.json({ status: 'friends' });
    }
    friendships.splice(idx, 1);
    return res.json({ status: 'none' });
  });

  app.delete('/api/friends/:userId', requireMockAuth, (req: MockRequest, res) => {
    const me = req.mockUser!;
    const otherId = Number(req.params.userId);
    const idx = friendships.findIndex(
      (f) =>
        (f.requesterId === me.id && f.addresseeId === otherId) ||
        (f.requesterId === otherId && f.addresseeId === me.id)
    );
    if (idx !== -1) friendships.splice(idx, 1);
    return res.json({ success: true });
  });

  app.get('/api/blocks', requireMockAuth, (req: MockRequest, res) => {
    const me = req.mockUser!;
    const blocked = blocks
      .filter((b) => b.blockerId === me.id)
      .map((b) => findUser(b.blockedId))
      .filter((u): u is MockUser => Boolean(u))
      .map(toPublicUser);
    return res.json({ blocked });
  });

  app.post('/api/blocks/:userId', requireMockAuth, (req: MockRequest, res) => {
    const me = req.mockUser!;
    const targetId = Number(req.params.userId);
    if (!Number.isInteger(targetId) || targetId === me.id) return res.status(400).json({ error: 'Invalid user' });
    if (!blocks.some((b) => b.blockerId === me.id && b.blockedId === targetId)) {
      blocks.push({ blockerId: me.id, blockedId: targetId });
    }
    return res.json({ success: true });
  });

  app.delete('/api/blocks/:userId', requireMockAuth, (req: MockRequest, res) => {
    const me = req.mockUser!;
    const targetId = Number(req.params.userId);
    const idx = blocks.findIndex((b) => b.blockerId === me.id && b.blockedId === targetId);
    if (idx !== -1) blocks.splice(idx, 1);
    return res.json({ success: true });
  });

  // ---------------- POSTS, COMMENTS & HASHTAGS ----------------
  app.get('/api/posts/feed', (req: MockRequest, res) => {
    const viewerId = req.mockUser?.id ?? null;
    const filter = String(req.query.filter || 'home');
    const tag = String(req.query.tag || '').trim().replace(/^#/, '').toLowerCase();
    const limit = Math.min(Math.max(Number(req.query.limit) || 15, 1), 40);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    const myFriends = viewerId ? getFriendIds(viewerId) : new Set<number>();
    const mySaved = viewerId ? savedByUser.get(viewerId) || new Set<number>() : new Set<number>();

    let visible = posts
      .filter((p) => canSeePost(p, viewerId))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    if (filter === 'friends' && viewerId) {
      visible = visible.filter((p) => myFriends.has(p.authorId) || p.authorId === viewerId);
    } else if (filter === 'saved' && viewerId) {
      visible = visible.filter((p) => mySaved.has(p.id));
    } else if (filter === 'videos') {
      visible = visible.filter((p) => p.postType === 'video');
    } else if (filter === 'memories' && viewerId) {
      visible = visible.filter((p) => p.authorId === viewerId && Date.now() - p.createdAt.getTime() >= 86_400_000);
    } else if (filter === 'suggested' && viewerId) {
      visible = visible.filter((p) => !myFriends.has(p.authorId) && p.authorId !== viewerId && p.audience === 'public');
    }

    if (tag) {
      const rx = new RegExp(`(^|\\s)#${tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\b|$)`, 'i');
      visible = visible.filter((p) => rx.test(p.content));
    }

    const slice = visible.slice(offset, offset + limit).map((p) => hydratePost(p, viewerId));
    return res.json({
      posts: slice,
      hasMore: offset + slice.length < visible.length,
      nextOffset: offset + slice.length,
    });
  });

  app.get('/api/hashtags/trending', (_req, res) => {
    const counts = new Map<string, number>();
    for (const p of posts) {
      if (p.isDeleted || p.audience !== 'public') continue;
      const matches = p.content.match(/(?:^|\s)(#[a-zA-Z0-9_]{2,50})/g) || [];
      for (const m of matches) {
        const clean = m.trim().toLowerCase();
        counts.set(clean, (counts.get(clean) || 0) + 1);
      }
    }
    const hashtags = Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([tag, count]) => ({ tag, count }));
    return res.json({ hashtags });
  });

  app.get('/api/posts/user/:userId', (req: MockRequest, res) => {
    const targetId = Number(req.params.userId);
    const viewerId = req.mockUser?.id ?? null;
    if (!Number.isInteger(targetId)) return res.status(400).json({ error: 'Invalid user ID' });
    const list = posts
      .filter((p) => p.authorId === targetId && canSeePost(p, viewerId))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((p) => hydratePost(p, viewerId));
    return res.json({ posts: list });
  });

  app.get('/api/posts/:id', (req: MockRequest, res) => {
    const postId = Number(req.params.id);
    const viewerId = req.mockUser?.id ?? null;
    const found = posts.find((p) => p.id === postId && canSeePost(p, viewerId));
    if (!found) return res.status(404).json({ error: 'Post not found' });
    return res.json({ post: hydratePost(found, viewerId) });
  });

  app.post('/api/posts', requireMockAuth, (req: MockRequest, res) => {
    const me = req.mockUser!;
    const body = (req.body || {}) as Record<string, unknown>;
    const content = String(body.content || '').trim();
    const linkUrl = String(body.linkUrl || '').trim();
    const linkTitle = String(body.linkTitle || '').trim();
    const location = String(body.location || '').trim();
    const audience = body.audience === 'friends' || body.audience === 'only_me' ? body.audience : 'public';
    const rawMedia = Array.isArray(body.media) ? body.media : [];
    const sharedPostId = Number.isInteger(Number(body.sharedPostId)) && Number(body.sharedPostId) > 0 ? Number(body.sharedPostId) : null;
    const groupId = Number.isInteger(Number(body.groupId)) && Number(body.groupId) > 0 ? Number(body.groupId) : null;
    const pageId = Number.isInteger(Number(body.pageId)) && Number(body.pageId) > 0 ? Number(body.pageId) : null;
    const eventId = Number.isInteger(Number(body.eventId)) && Number(body.eventId) > 0 ? Number(body.eventId) : null;

    if (!content && rawMedia.length === 0 && !sharedPostId && !linkUrl) {
      return res.status(400).json({ error: 'Post cannot be empty' });
    }
    if (linkUrl && !/^https?:\/\//i.test(linkUrl)) {
      return res.status(400).json({ error: 'Link URL must start with http:// or https://' });
    }

    const media: MockMedia[] = [];
    for (const item of rawMedia.slice(0, 10)) {
      const m = item as Record<string, unknown>;
      const url = String(m.url || '').trim();
      if (!url || !isSafeMediaOrHttpUrl(url)) continue;
      media.push({
        id: nextId(),
        url,
        thumbnailUrl: typeof m.thumbnailUrl === 'string' && isSafeMediaOrHttpUrl(m.thumbnailUrl) ? m.thumbnailUrl : url,
        mediaType: m.mediaType === 'video' ? 'video' : 'image',
        caption: String(m.caption || ''),
        durationSec: Number(m.durationSec) || 0,
        width: Number(m.width) || 0,
        height: Number(m.height) || 0,
        allowDownloads: m.allowDownloads !== false,
        subtitles: [],
      });
    }

    let postType = 'text';
    if (sharedPostId) postType = 'shared';
    else if (media.some((m) => m.mediaType === 'video')) postType = 'video';
    else if (media.length > 1) postType = 'multi_image';
    else if (media.length === 1) postType = 'image';
    else if (linkUrl) postType = 'link';

    const now = new Date();
    const created: MockPost = {
      id: nextId(),
      authorId: me.id,
      groupId,
      pageId,
      eventId,
      sharedPostId,
      postType,
      content,
      linkUrl,
      linkTitle,
      location,
      audience,
      viewCount: 1,
      isDeleted: false,
      media,
      createdAt: now,
      updatedAt: now,
    };
    posts.unshift(created);
    return res.status(201).json({ post: hydratePost(created, me.id) });
  });

  app.patch('/api/posts/:id', requireMockAuth, (req: MockRequest, res) => {
    const me = req.mockUser!;
    const post = posts.find((p) => p.id === Number(req.params.id) && !p.isDeleted);
    if (!post) return res.status(404).json({ error: 'Post not found' });
    if (post.authorId !== me.id) return res.status(403).json({ error: 'Forbidden' });
    if (typeof req.body?.content === 'string') post.content = req.body.content.trim();
    if (req.body?.audience === 'public' || req.body?.audience === 'friends' || req.body?.audience === 'only_me') {
      post.audience = req.body.audience;
    }
    post.updatedAt = new Date();
    return res.json({ post: hydratePost(post, me.id) });
  });

  app.delete('/api/posts/:id', requireMockAuth, (req: MockRequest, res) => {
    const me = req.mockUser!;
    const post = posts.find((p) => p.id === Number(req.params.id) && !p.isDeleted);
    if (!post) return res.status(404).json({ error: 'Post not found' });
    if (post.authorId !== me.id) return res.status(403).json({ error: 'Forbidden' });
    post.isDeleted = true;
    return res.json({ success: true });
  });

  app.post('/api/posts/:id/view', (req, res) => {
    const post = posts.find((p) => p.id === Number(req.params.id) && !p.isDeleted);
    if (post) post.viewCount += 1;
    return res.json({ viewCount: post?.viewCount || 0 });
  });

  app.post('/api/posts/:id/react', requireMockAuth, (req: MockRequest, res) => {
    const me = req.mockUser!;
    const postId = Number(req.params.id);
    const parsed = z.enum(['like', 'love', 'care', 'haha', 'wow', 'sad', 'angry']).safeParse(req.body?.type);
    if (!Number.isInteger(postId) || !parsed.success) return res.status(400).json({ error: 'Invalid reaction' });
    const post = posts.find((p) => p.id === postId && !p.isDeleted);
    if (!post) return res.status(404).json({ error: 'Post not found' });
    const idx = reactions.findIndex((r) => r.postId === postId && r.userId === me.id);
    let myReaction: string | null = parsed.data;
    if (idx !== -1) {
      if (reactions[idx].type === parsed.data) {
        reactions.splice(idx, 1);
        myReaction = null;
      } else {
        reactions[idx].type = parsed.data;
      }
    } else {
      reactions.push({ postId, userId: me.id, type: parsed.data });
    }
    const all = reactions.filter((r) => r.postId === postId);
    const reactionCounts: Record<string, number> = {};
    for (const r of all) reactionCounts[r.type] = (reactionCounts[r.type] || 0) + 1;
    return res.json({ myReaction, reactionCounts, totalReactions: all.length });
  });

  app.post('/api/posts/:id/save', requireMockAuth, (req: MockRequest, res) => {
    const me = req.mockUser!;
    const postId = Number(req.params.id);
    if (!savedByUser.has(me.id)) savedByUser.set(me.id, new Set());
    const set = savedByUser.get(me.id)!;
    if (set.has(postId)) {
      set.delete(postId);
      return res.json({ isSaved: false });
    }
    set.add(postId);
    return res.json({ isSaved: true });
  });

  app.post('/api/posts/:id/hide', requireMockAuth, (req: MockRequest, res) => {
    const me = req.mockUser!;
    const postId = Number(req.params.id);
    if (!hiddenByUser.has(me.id)) hiddenByUser.set(me.id, new Set());
    hiddenByUser.get(me.id)!.add(postId);
    return res.json({ success: true });
  });

  app.get('/api/posts/:id/comments', (req: MockRequest, res) => {
    const postId = Number(req.params.id);
    const viewerId = req.mockUser?.id ?? null;
    const list = comments
      .filter((c) => c.postId === postId && !c.isDeleted)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map((c) => {
        const author = findUser(c.authorId);
        return {
          id: c.id,
          postId: c.postId,
          parentId: c.parentId,
          content: c.content,
          mediaUrl: c.mediaUrl || '',
          mediaType: c.mediaType || '',
          createdAt: c.createdAt.toISOString(),
          updatedAt: c.updatedAt.toISOString(),
          author: author ? toPublicUser(author) : undefined,
          reactionCount: c.likedBy.size,
          myReaction: viewerId ? c.likedBy.has(viewerId) : false,
        };
      });
    return res.json({ comments: list });
  });

  app.post('/api/posts/:id/comments', requireMockAuth, (req: MockRequest, res) => {
    const me = req.mockUser!;
    const postId = Number(req.params.id);
    const content = String(req.body?.content || '').trim();
    const mediaUrl = String(req.body?.mediaUrl || '').trim();
    const rawType = String(req.body?.mediaType || '').trim();
    const mediaType = mediaUrl && ['photo', 'sticker', 'gif'].includes(rawType) ? rawType : mediaUrl ? 'photo' : '';
    const parentId = Number.isInteger(Number(req.body?.parentId)) && Number(req.body?.parentId) > 0 ? Number(req.body?.parentId) : null;
    if (!content && !mediaUrl) return res.status(400).json({ error: 'Comment cannot be empty' });
    if (mediaUrl && !isSafeMediaOrHttpUrl(mediaUrl)) {
      return res.status(400).json({ error: 'Invalid comment attachment URL' });
    }
    if (!posts.some((p) => p.id === postId && !p.isDeleted)) return res.status(404).json({ error: 'Post not found' });
    const now = new Date();
    const created: MockComment = {
      id: nextId(),
      postId,
      authorId: me.id,
      parentId,
      content,
      mediaUrl,
      mediaType,
      isDeleted: false,
      likedBy: new Set(),
      createdAt: now,
      updatedAt: now,
    };
    comments.push(created);
    return res.status(201).json({
      comment: {
        id: created.id,
        postId: created.postId,
        parentId: created.parentId,
        content: created.content,
        mediaUrl: created.mediaUrl || '',
        mediaType: created.mediaType || '',
        createdAt: created.createdAt.toISOString(),
        updatedAt: created.updatedAt.toISOString(),
        author: toPublicUser(me),
        reactionCount: 0,
        myReaction: false,
      },
    });
  });

  app.patch('/api/comments/:id', requireMockAuth, (req: MockRequest, res) => {
    const c = comments.find((item) => item.id === Number(req.params.id) && !item.isDeleted);
    if (!c) return res.status(404).json({ error: 'Comment not found' });
    if (c.authorId !== req.mockUser!.id) return res.status(403).json({ error: 'Forbidden' });
    const content = String(req.body?.content || '').trim();
    if (!content) return res.status(400).json({ error: 'Comment cannot be empty' });
    c.content = content;
    c.updatedAt = new Date();
    return res.json({ comment: { id: c.id, content: c.content, updatedAt: c.updatedAt.toISOString() } });
  });

  app.delete('/api/comments/:id', requireMockAuth, (req: MockRequest, res) => {
    const c = comments.find((item) => item.id === Number(req.params.id) && !item.isDeleted);
    if (!c) return res.status(404).json({ error: 'Comment not found' });
    if (c.authorId !== req.mockUser!.id) return res.status(403).json({ error: 'Forbidden' });
    c.isDeleted = true;
    return res.json({ success: true });
  });

  app.post('/api/comments/:id/react', requireMockAuth, (req: MockRequest, res) => {
    const me = req.mockUser!;
    const c = comments.find((item) => item.id === Number(req.params.id) && !item.isDeleted);
    if (!c) return res.status(404).json({ error: 'Comment not found' });
    if (c.likedBy.has(me.id)) c.likedBy.delete(me.id);
    else c.likedBy.add(me.id);
    return res.json({ reactionCount: c.likedBy.size, myReaction: c.likedBy.has(me.id) });
  });

  // ---------------- STORIES & DRAFTS ----------------
  app.get('/api/stories', (req: MockRequest, res) => {
    const viewerId = req.mockUser?.id ?? null;
    const now = Date.now();
    const myFriends = viewerId ? getFriendIds(viewerId) : new Set<number>();
    const visible = stories
      .filter((s) => s.expiresAt.getTime() > now)
      .filter((s) => s.privacy === 'public' || s.authorId === viewerId || (viewerId !== null && myFriends.has(s.authorId)))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((s) => {
        const author = findUser(s.authorId);
        return {
          id: s.id,
          authorId: s.authorId,
          author: author ? toPublicUser(author) : undefined,
          mediaUrl: s.mediaUrl,
          mediaType: s.mediaType,
          caption: s.caption,
          textOverlay: s.textOverlay,
          bgColor: s.bgColor,
          privacy: s.privacy,
          expiresAt: s.expiresAt.toISOString(),
          createdAt: s.createdAt.toISOString(),
          viewCount: s.viewers.size,
          viewedByMe: viewerId ? s.viewers.has(viewerId) : false,
        };
      });
    return res.json({ stories: visible });
  });

  app.post('/api/stories', requireMockAuth, (req: MockRequest, res) => {
    const me = req.mockUser!;
    const mediaUrl = String(req.body?.mediaUrl || '').trim();
    const mediaType = req.body?.mediaType === 'image' || req.body?.mediaType === 'video' ? req.body.mediaType : 'text';
    const caption = String(req.body?.caption || '').trim();
    const textOverlay = String(req.body?.textOverlay || '').trim();
    const bgColor = String(req.body?.bgColor || '#0866FF').slice(0, 30);
    const privacy = req.body?.privacy === 'friends' ? 'friends' : 'public';
    if (mediaUrl && !isSafeMediaOrHttpUrl(mediaUrl)) return res.status(400).json({ error: 'Invalid story media URL' });
    if (!mediaUrl && !textOverlay && !caption) return res.status(400).json({ error: 'Story requires media or text' });
    const now = new Date();
    const created: MockStory = {
      id: nextId(),
      authorId: me.id,
      mediaUrl,
      mediaType,
      caption,
      textOverlay,
      bgColor,
      privacy,
      viewers: new Map(),
      expiresAt: new Date(now.getTime() + 24 * 3_600_000),
      createdAt: now,
    };
    stories.unshift(created);
    return res.status(201).json({
      story: {
        id: created.id,
        authorId: created.authorId,
        author: toPublicUser(me),
        mediaUrl: created.mediaUrl,
        mediaType: created.mediaType,
        caption: created.caption,
        textOverlay: created.textOverlay,
        bgColor: created.bgColor,
        privacy: created.privacy,
        expiresAt: created.expiresAt.toISOString(),
        createdAt: created.createdAt.toISOString(),
        viewCount: 0,
        viewedByMe: false,
      },
    });
  });

  app.post('/api/stories/:id/view', requireMockAuth, (req: MockRequest, res) => {
    const story = stories.find((s) => s.id === Number(req.params.id));
    if (story && story.authorId !== req.mockUser!.id) {
      story.viewers.set(req.mockUser!.id, new Date());
    }
    return res.json({ success: true });
  });

  app.get('/api/stories/:id/viewers', requireMockAuth, (req: MockRequest, res) => {
    const story = stories.find((s) => s.id === Number(req.params.id));
    if (!story) return res.status(404).json({ error: 'Story not found' });
    if (story.authorId !== req.mockUser!.id) return res.status(403).json({ error: 'Forbidden' });
    const viewers = Array.from(story.viewers.entries())
      .map(([uid, viewedAt]) => {
        const u = findUser(uid);
        return u ? { ...toPublicUser(u), viewedAt: viewedAt.toISOString() } : null;
      })
      .filter(Boolean);
    return res.json({ viewers });
  });

  app.delete('/api/stories/:id', requireMockAuth, (req: MockRequest, res) => {
    const idx = stories.findIndex((s) => s.id === Number(req.params.id));
    if (idx === -1) return res.status(404).json({ error: 'Story not found' });
    if (stories[idx].authorId !== req.mockUser!.id) return res.status(403).json({ error: 'Forbidden' });
    stories.splice(idx, 1);
    return res.json({ success: true });
  });

  app.get('/api/drafts', requireMockAuth, (req: MockRequest, res) => {
    return res.json({ draft: draftsByUser.get(req.mockUser!.id) || null });
  });
  app.put('/api/drafts', requireMockAuth, (req: MockRequest, res) => {
    const draft = { ...(req.body || {}), updatedAt: new Date().toISOString() };
    draftsByUser.set(req.mockUser!.id, draft);
    return res.json({ draft });
  });
  app.delete('/api/drafts', requireMockAuth, (req: MockRequest, res) => {
    draftsByUser.delete(req.mockUser!.id);
    return res.json({ success: true });
  });

  // ---------------- CONVERSATIONS & MESSAGES ----------------
  app.get('/api/conversations', requireMockAuth, (req: MockRequest, res) => {
    const me = req.mockUser!;
    const list = conversations
      .filter((c) => c.memberIds.includes(me.id))
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
      .map((c) => {
        const convMsgs = messages
          .filter((m) => m.conversationId === c.id && !m.isDeleted)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        const last = convMsgs[0] || null;
        const lastRead = c.lastReadByUser.get(me.id) || 0;
        return {
          id: c.id,
          isGroup: c.isGroup,
          title: c.title,
          members: c.memberIds.map((id) => findUser(id)).filter((u): u is MockUser => Boolean(u)).map(toPublicUser),
          lastMessage: last
            ? {
                id: last.id,
                senderId: last.senderId,
                body: last.body,
                attachmentName: last.attachmentName,
                createdAt: last.createdAt.toISOString(),
              }
            : null,
          unreadCount: convMsgs.filter((m) => m.id > lastRead && m.senderId !== me.id).length,
          updatedAt: c.updatedAt.toISOString(),
        };
      });
    return res.json({ conversations: list });
  });

  app.post('/api/conversations', requireMockAuth, (req: MockRequest, res) => {
    const me = req.mockUser!;
    const rawIds: number[] = Array.isArray(req.body?.participantIds)
      ? req.body.participantIds.map(Number).filter((n: number) => Number.isInteger(n) && n !== me.id && Boolean(findUser(n)))
      : [];
    const memberIds = Array.from(new Set([me.id, ...rawIds]));
    if (memberIds.length < 2) return res.status(400).json({ error: 'Select at least one participant' });
    const isGroup = memberIds.length > 2 || Boolean(req.body?.title);
    if (!isGroup) {
      const existing = conversations.find(
        (c) => !c.isGroup && c.memberIds.length === 2 && memberIds.every((id) => c.memberIds.includes(id))
      );
      if (existing) return res.json({ conversationId: existing.id });
    }
    const created: MockConversation = {
      id: nextId(),
      isGroup,
      title: isGroup ? String(req.body?.title || '').trim() : '',
      memberIds,
      lastReadByUser: new Map(),
      updatedAt: new Date(),
    };
    conversations.unshift(created);
    return res.status(201).json({ conversationId: created.id });
  });

  app.get('/api/conversations/:id/messages', requireMockAuth, (req: MockRequest, res) => {
    const me = req.mockUser!;
    const conv = conversations.find((c) => c.id === Number(req.params.id) && c.memberIds.includes(me.id));
    if (!conv) return res.status(404).json({ error: 'Conversation not found' });
    const q = String(req.query.q || '').trim().toLowerCase();
    const list = messages
      .filter((m) => m.conversationId === conv.id && !m.isDeleted && (!q || m.body.toLowerCase().includes(q)))
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map((m) => {
        const grouped = new Map<string, { count: number; reactedByMe: boolean }>();
        for (const r of m.reactions) {
          const curr = grouped.get(r.emoji) || { count: 0, reactedByMe: false };
          curr.count += 1;
          if (r.userId === me.id) curr.reactedByMe = true;
          grouped.set(r.emoji, curr);
        }
        const sender = findUser(m.senderId);
        return {
          id: m.id,
          conversationId: m.conversationId,
          senderId: m.senderId,
          sender: sender ? toPublicUser(sender) : undefined,
          body: m.body,
          attachmentUrl: m.attachmentUrl,
          attachmentName: m.attachmentName,
          attachmentType: m.attachmentType,
          reactions: Array.from(grouped.entries()).map(([emoji, meta]) => ({ emoji, ...meta })),
          createdAt: m.createdAt.toISOString(),
        };
      });
    return res.json({
      messages: list,
      readReceipts: Array.from(conv.lastReadByUser.entries()).map(([userId, lastReadMessageId]) => ({
        userId,
        lastReadMessageId,
      })),
    });
  });

  app.post('/api/conversations/:id/messages', requireMockAuth, (req: MockRequest, res) => {
    const me = req.mockUser!;
    const conv = conversations.find((c) => c.id === Number(req.params.id) && c.memberIds.includes(me.id));
    if (!conv) return res.status(404).json({ error: 'Conversation not found' });
    const body = String(req.body?.body || '').trim();
    const attachmentUrl = String(req.body?.attachmentUrl || '').trim();
    if (!body && !attachmentUrl) return res.status(400).json({ error: 'Message cannot be empty' });
    if (attachmentUrl && !isSafeMediaOrHttpUrl(attachmentUrl)) {
      return res.status(400).json({ error: 'Invalid attachment URL' });
    }
    const now = new Date();
    const created: MockMessage = {
      id: nextId(),
      conversationId: conv.id,
      senderId: me.id,
      body,
      attachmentUrl,
      attachmentName: String(req.body?.attachmentName || ''),
      attachmentType: String(req.body?.attachmentType || ''),
      isDeleted: false,
      reactions: [],
      createdAt: now,
    };
    messages.push(created);
    conv.updatedAt = now;
    conv.lastReadByUser.set(me.id, created.id);
    return res.status(201).json({
      message: {
        ...created,
        sender: toPublicUser(me),
        reactions: [],
        createdAt: created.createdAt.toISOString(),
      },
    });
  });

  app.post('/api/conversations/:id/read', requireMockAuth, (req: MockRequest, res) => {
    const me = req.mockUser!;
    const conv = conversations.find((c) => c.id === Number(req.params.id) && c.memberIds.includes(me.id));
    if (conv) {
      const latest = messages
        .filter((m) => m.conversationId === conv.id && !m.isDeleted)
        .reduce((max, m) => Math.max(max, m.id), 0);
      if (latest > 0) conv.lastReadByUser.set(me.id, latest);
    }
    return res.json({ success: true });
  });

  app.delete('/api/messages/:id', requireMockAuth, (req: MockRequest, res) => {
    const msg = messages.find((m) => m.id === Number(req.params.id));
    if (!msg) return res.status(404).json({ error: 'Message not found' });
    if (msg.senderId !== req.mockUser!.id) return res.status(403).json({ error: 'Forbidden' });
    msg.isDeleted = true;
    return res.json({ success: true });
  });

  app.post('/api/messages/:id/react', requireMockAuth, (req: MockRequest, res) => {
    const me = req.mockUser!;
    const msg = messages.find((m) => m.id === Number(req.params.id) && !m.isDeleted);
    const emoji = String(req.body?.emoji || '');
    if (!msg || !['❤️', '😆', '😮', '😢', '😡', '👍'].includes(emoji)) {
      return res.status(400).json({ error: 'Invalid message reaction' });
    }
    const idx = msg.reactions.findIndex((r) => r.userId === me.id && r.emoji === emoji);
    if (idx !== -1) msg.reactions.splice(idx, 1);
    else msg.reactions.push({ userId: me.id, emoji });
    return res.json({ success: true });
  });

  // ---------------- GROUPS ----------------
  const serializeGroup = (g: MockGroup, viewerId: number | null) => {
    const mine = viewerId ? g.members.find((m) => m.userId === viewerId) : null;
    return {
      id: g.id,
      name: g.name,
      slug: g.slug,
      description: g.description,
      privacy: g.privacy,
      coverUrl: g.coverUrl,
      rules: g.rules,
      creatorId: g.creatorId,
      createdAt: g.createdAt.toISOString(),
      memberCount: g.members.filter((m) => m.status === 'active').length,
      myStatus: mine?.status || null,
      myRole: mine?.role || null,
    };
  };

  app.get('/api/groups', (req: MockRequest, res) => {
    const viewerId = req.mockUser?.id ?? null;
    return res.json({ groups: groups.map((g) => serializeGroup(g, viewerId)) });
  });

  app.post('/api/groups', requireMockAuth, (req: MockRequest, res) => {
    const me = req.mockUser!;
    const name = String(req.body?.name || '').trim();
    if (name.length < 2) return res.status(400).json({ error: 'Group name is required' });
    const coverUrl = String(req.body?.coverUrl || '').trim();
    if (coverUrl && !isSafeMediaOrHttpUrl(coverUrl)) return res.status(400).json({ error: 'Invalid cover URL' });
    const now = new Date();
    const created: MockGroup = {
      id: nextId(),
      name,
      slug: `${slugify(name)}-${crypto.randomBytes(2).toString('hex')}`,
      description: String(req.body?.description || '').trim(),
      privacy: req.body?.privacy === 'private' ? 'private' : 'public',
      coverUrl: coverUrl || IMG.horizon,
      rules: String(req.body?.rules || '').trim(),
      creatorId: me.id,
      members: [{ userId: me.id, role: 'admin', status: 'active', createdAt: now }],
      createdAt: now,
    };
    groups.unshift(created);
    return res.status(201).json({ group: serializeGroup(created, me.id) });
  });

  app.get('/api/groups/:id', (req: MockRequest, res) => {
    const group = groups.find((g) => g.id === Number(req.params.id));
    if (!group) return res.status(404).json({ error: 'Group not found' });
    const viewerId = req.mockUser?.id ?? null;
    const mine = viewerId ? group.members.find((m) => m.userId === viewerId) : null;
    const isMember = mine?.status === 'active';
    const isMod = mine?.role === 'admin' || mine?.role === 'moderator';
    return res.json({
      group: serializeGroup(group, viewerId),
      members: group.members
        .filter((m) => m.status === 'active')
        .map((m) => {
          const u = findUser(m.userId);
          return u ? { ...toPublicUser(u), role: m.role } : null;
        })
        .filter(Boolean),
      pendingRequests: isMod
        ? group.members
            .filter((m) => m.status === 'pending')
            .map((m) => {
              const u = findUser(m.userId);
              return u ? { ...toPublicUser(u), requestedAt: m.createdAt.toISOString() } : null;
            })
            .filter(Boolean)
        : [],
      posts:
        group.privacy === 'public' || isMember
          ? posts.filter((p) => p.groupId === group.id && !p.isDeleted).map((p) => hydratePost(p, viewerId))
          : [],
    });
  });

  app.post('/api/groups/:id/join', requireMockAuth, (req: MockRequest, res) => {
    const me = req.mockUser!;
    const group = groups.find((g) => g.id === Number(req.params.id));
    if (!group) return res.status(404).json({ error: 'Group not found' });
    const existing = group.members.find((m) => m.userId === me.id);
    if (!existing) {
      const status = group.privacy === 'private' ? 'pending' : 'active';
      group.members.push({ userId: me.id, role: 'member', status, createdAt: new Date() });
      return res.json({ status });
    }
    return res.json({ status: existing.status });
  });

  app.post('/api/groups/:id/leave', requireMockAuth, (req: MockRequest, res) => {
    const me = req.mockUser!;
    const group = groups.find((g) => g.id === Number(req.params.id));
    if (group) group.members = group.members.filter((m) => m.userId !== me.id);
    return res.json({ success: true });
  });

  // ---------------- PAGES ----------------
  const serializePage = (p: MockPage, viewerId: number | null) => ({
    id: p.id,
    name: p.name,
    slug: p.slug,
    category: p.category,
    description: p.description,
    avatarUrl: p.avatarUrl,
    coverUrl: p.coverUrl,
    ownerId: p.ownerId,
    createdAt: p.createdAt.toISOString(),
    followerCount: p.followerIds.size,
    isFollowing: viewerId ? p.followerIds.has(viewerId) : false,
    isOwner: viewerId ? p.ownerId === viewerId : false,
    isAdmin: viewerId ? p.adminIds.has(viewerId) : false,
  });

  app.get('/api/pages', (req: MockRequest, res) => {
    const viewerId = req.mockUser?.id ?? null;
    return res.json({ pages: pages.map((p) => serializePage(p, viewerId)) });
  });

  app.post('/api/pages', requireMockAuth, (req: MockRequest, res) => {
    const me = req.mockUser!;
    const name = String(req.body?.name || '').trim();
    if (name.length < 2) return res.status(400).json({ error: 'Page name is required' });
    const coverUrl = String(req.body?.coverUrl || '').trim();
    const avatarUrl = String(req.body?.avatarUrl || '').trim();
    if (!isSafeMediaOrHttpUrl(coverUrl) || !isSafeMediaOrHttpUrl(avatarUrl)) {
      return res.status(400).json({ error: 'Invalid media URL' });
    }
    const category = ['business', 'creator', 'community', 'organization'].includes(req.body?.category)
      ? req.body.category
      : 'community';
    const created: MockPage = {
      id: nextId(),
      name,
      slug: `${slugify(name)}-${crypto.randomBytes(2).toString('hex')}`,
      category,
      description: String(req.body?.description || '').trim(),
      avatarUrl,
      coverUrl: coverUrl || IMG.hero,
      ownerId: me.id,
      adminIds: new Set([me.id]),
      followerIds: new Set([me.id]),
      createdAt: new Date(),
    };
    pages.unshift(created);
    return res.status(201).json({ page: serializePage(created, me.id) });
  });

  app.get('/api/pages/:id', (req: MockRequest, res) => {
    const page = pages.find((p) => p.id === Number(req.params.id));
    if (!page) return res.status(404).json({ error: 'Page not found' });
    const viewerId = req.mockUser?.id ?? null;
    const pagePosts = posts.filter((p) => p.pageId === page.id && !p.isDeleted);
    const totalReactions = pagePosts.reduce(
      (sum, p) => sum + reactions.filter((r) => r.postId === p.id).length,
      0
    );
    return res.json({
      page: serializePage(page, viewerId),
      insights: { followers: page.followerIds.size, postsCount: pagePosts.length, totalReactions },
      posts: pagePosts.map((p) => hydratePost(p, viewerId)),
    });
  });

  app.post('/api/pages/:id/follow', requireMockAuth, (req: MockRequest, res) => {
    const me = req.mockUser!;
    const page = pages.find((p) => p.id === Number(req.params.id));
    if (!page) return res.status(404).json({ error: 'Page not found' });
    if (page.followerIds.has(me.id)) page.followerIds.delete(me.id);
    else page.followerIds.add(me.id);
    return res.json({ isFollowing: page.followerIds.has(me.id), followerCount: page.followerIds.size });
  });

  // ---------------- MARKETPLACE ----------------
  app.get('/api/marketplace', (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const category = String(req.query.category || '').trim();
    const condition = String(req.query.condition || '').trim();
    const filtered = listings
      .filter((item) => item.status === 'active')
      .filter((item) => (!category || category === 'All' || item.category === category))
      .filter((item) => (!condition || condition === 'all' || item.condition === condition))
      .filter(
        (item) =>
          !q ||
          item.title.toLowerCase().includes(q) ||
          item.description.toLowerCase().includes(q) ||
          item.location.toLowerCase().includes(q)
      )
      .map((item) => {
        const seller = findUser(item.sellerId);
        return {
          ...item,
          createdAt: item.createdAt.toISOString(),
          seller: seller ? toPublicUser(seller) : undefined,
        };
      });
    return res.json({ listings: filtered });
  });

  app.post('/api/marketplace', requireMockAuth, (req: MockRequest, res) => {
    const me = req.mockUser!;
    const title = String(req.body?.title || '').trim();
    if (title.length < 2) return res.status(400).json({ error: 'Title is required' });
    const rawImages = Array.isArray(req.body?.images)
      ? req.body.images.filter((u: unknown): u is string => typeof u === 'string' && isSafeMediaOrHttpUrl(u))
      : [];
    const created: MockListing = {
      id: nextId(),
      sellerId: me.id,
      title,
      description: String(req.body?.description || '').trim(),
      priceCents: Math.max(0, Math.round(Number(req.body?.priceCents ?? Number(req.body?.price || 0) * 100))),
      currency: 'USD',
      category: String(req.body?.category || 'Other'),
      condition: String(req.body?.condition || 'good'),
      location: String(req.body?.location || me.location || 'Local pickup'),
      images: rawImages.length > 0 ? rawImages : [IMG.workspace],
      status: 'active',
      createdAt: new Date(),
    };
    listings.unshift(created);
    return res.status(201).json({
      listing: { ...created, createdAt: created.createdAt.toISOString(), seller: toPublicUser(me) },
    });
  });

  app.delete('/api/marketplace/:id', requireMockAuth, (req: MockRequest, res) => {
    const idx = listings.findIndex((i) => i.id === Number(req.params.id));
    if (idx === -1) return res.status(404).json({ error: 'Listing not found' });
    if (listings[idx].sellerId !== req.mockUser!.id) return res.status(403).json({ error: 'Forbidden' });
    listings.splice(idx, 1);
    return res.json({ success: true });
  });

  // ---------------- EVENTS ----------------
  const serializeEvent = (ev: MockEvent, viewerId: number | null) => {
    const vals = Array.from(ev.rsvps.values());
    return {
      id: ev.id,
      title: ev.title,
      description: ev.description,
      coverUrl: ev.coverUrl,
      startTime: ev.startTime.toISOString(),
      endTime: ev.endTime ? ev.endTime.toISOString() : null,
      venue: ev.venue,
      isOnline: ev.isOnline,
      meetingUrl: ev.meetingUrl,
      visibility: ev.visibility,
      creatorId: ev.creatorId,
      createdAt: ev.createdAt.toISOString(),
      goingCount: vals.filter((v) => v === 'going').length,
      interestedCount: vals.filter((v) => v === 'interested').length,
      myRsvp: viewerId ? ev.rsvps.get(viewerId) || null : null,
    };
  };

  app.get('/api/events', (req: MockRequest, res) => {
    const viewerId = req.mockUser?.id ?? null;
    const list = events
      .filter((ev) => ev.visibility === 'public' || ev.creatorId === viewerId || (viewerId !== null && ev.rsvps.has(viewerId)))
      .sort((a, b) => a.startTime.getTime() - b.startTime.getTime())
      .map((ev) => serializeEvent(ev, viewerId));
    return res.json({ events: list });
  });

  app.post('/api/events', requireMockAuth, (req: MockRequest, res) => {
    const me = req.mockUser!;
    const title = String(req.body?.title || '').trim();
    const startTime = new Date(String(req.body?.startTime || ''));
    if (title.length < 2 || Number.isNaN(startTime.getTime())) {
      return res.status(400).json({ error: 'Title and valid start time are required' });
    }
    const coverUrl = String(req.body?.coverUrl || '').trim();
    const meetingUrl = String(req.body?.meetingUrl || '').trim();
    if (!isSafeMediaOrHttpUrl(coverUrl) || !isSafeMediaOrHttpUrl(meetingUrl)) {
      return res.status(400).json({ error: 'Invalid URL' });
    }
    const created: MockEvent = {
      id: nextId(),
      title,
      description: String(req.body?.description || '').trim(),
      coverUrl: coverUrl || IMG.horizon,
      startTime,
      endTime: null,
      venue: String(req.body?.venue || '').trim(),
      isOnline: Boolean(req.body?.isOnline),
      meetingUrl,
      visibility: req.body?.visibility === 'private' ? 'private' : 'public',
      creatorId: me.id,
      rsvps: new Map([[me.id, 'going']]),
      createdAt: new Date(),
    };
    events.push(created);
    return res.status(201).json({ event: serializeEvent(created, me.id) });
  });

  app.get('/api/events/:id', (req: MockRequest, res) => {
    const ev = events.find((e) => e.id === Number(req.params.id));
    if (!ev) return res.status(404).json({ error: 'Event not found' });
    const viewerId = req.mockUser?.id ?? null;
    return res.json({
      event: serializeEvent(ev, viewerId),
      posts: posts.filter((p) => p.eventId === ev.id && !p.isDeleted).map((p) => hydratePost(p, viewerId)),
    });
  });

  app.post('/api/events/:id/rsvp', requireMockAuth, (req: MockRequest, res) => {
    const me = req.mockUser!;
    const ev = events.find((e) => e.id === Number(req.params.id));
    const rsvp = req.body?.rsvpStatus;
    if (!ev || !['going', 'interested', 'not_going'].includes(rsvp)) {
      return res.status(400).json({ error: 'Invalid RSVP status' });
    }
    ev.rsvps.set(me.id, rsvp);
    return res.json({ event: serializeEvent(ev, me.id), rsvpStatus: rsvp });
  });

  app.post('/api/events/:id/invite', requireMockAuth, (_req, res) => res.json({ success: true }));

  // ---------------- SEARCH & NOTIFICATIONS ----------------
  app.get('/api/search', (req: MockRequest, res) => {
    const raw = String(req.query.q || '').trim();
    const viewerId = req.mockUser?.id ?? null;
    if (!raw) {
      return res.json({ users: [], posts: [], hashtags: [], groups: [], pages: [], marketplace: [], events: [] });
    }
    if (viewerId) {
      const prev = recentSearchesByUser.get(viewerId) || [];
      recentSearchesByUser.set(viewerId, [raw, ...prev.filter((x) => x.toLowerCase() !== raw.toLowerCase())].slice(0, 6));
    }
    const isTag = raw.startsWith('#');
    const q = raw.toLowerCase().replace(/^#/, '');
    const matchedPosts = posts.filter((p) => canSeePost(p, viewerId) && p.content.toLowerCase().includes(q));
    const tagCounts = new Map<string, number>();
    for (const p of matchedPosts) {
      const matches = p.content.match(/(?:^|\s)(#[a-zA-Z0-9_]{2,50})/g) || [];
      for (const m of matches) {
        const clean = m.trim().toLowerCase();
        if (clean.includes(q)) tagCounts.set(clean, (tagCounts.get(clean) || 0) + 1);
      }
    }
    return res.json({
      users: isTag
        ? []
        : users
            .filter(
              (u) =>
                u.status === 'active' &&
                u.privacySearchable &&
                (`${u.firstName} ${u.lastName} ${u.username} ${u.bio}`).toLowerCase().includes(q)
            )
            .map(toPublicUser),
      posts: matchedPosts.map((p) => hydratePost(p, viewerId)),
      hashtags: Array.from(tagCounts.entries()).map(([tag, count]) => ({ tag, count })),
      groups: isTag
        ? []
        : groups.filter((g) => `${g.name} ${g.description}`.toLowerCase().includes(q)).map((g) => serializeGroup(g, viewerId)),
      pages: isTag
        ? []
        : pages.filter((p) => `${p.name} ${p.description}`.toLowerCase().includes(q)).map((p) => serializePage(p, viewerId)),
      marketplace: isTag
        ? []
        : listings.filter((i) => `${i.title} ${i.description} ${i.location}`.toLowerCase().includes(q)),
      events: isTag
        ? []
        : events.filter((e) => `${e.title} ${e.description} ${e.venue}`.toLowerCase().includes(q)).map((e) => serializeEvent(e, viewerId)),
    });
  });

  app.get('/api/search/recent', requireMockAuth, (req: MockRequest, res) => {
    return res.json({ queries: recentSearchesByUser.get(req.mockUser!.id) || [] });
  });

  app.delete('/api/search/recent', requireMockAuth, (req: MockRequest, res) => {
    recentSearchesByUser.set(req.mockUser!.id, []);
    return res.json({ success: true });
  });

  app.get('/api/notifications', requireMockAuth, (req: MockRequest, res) => {
    const me = req.mockUser!;
    const rows = notifications
      .filter((n) => n.recipientId === me.id)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return res.json({
      notifications: rows.map((n) => ({
        ...n,
        createdAt: n.createdAt.toISOString(),
        actor: n.actorId ? (() => { const a = findUser(n.actorId); return a ? toPublicUser(a) : null; })() : null,
      })),
      unreadCount: rows.filter((n) => !n.isRead).length,
    });
  });

  app.post('/api/notifications/:id/read', requireMockAuth, (req: MockRequest, res) => {
    const n = notifications.find((item) => item.id === Number(req.params.id) && item.recipientId === req.mockUser!.id);
    if (n) n.isRead = true;
    return res.json({ success: true });
  });

  app.post('/api/notifications/read-all', requireMockAuth, (req: MockRequest, res) => {
    for (const n of notifications) {
      if (n.recipientId === req.mockUser!.id) n.isRead = true;
    }
    return res.json({ success: true });
  });

  // ---------------- VIDEOS, PLAYLISTS & DOWNLOADS ----------------
  app.get('/api/videos/recommendations', (req: MockRequest, res) => {
    const viewerId = req.mockUser?.id ?? null;
    const excludePostId = Number(req.query.excludePostId) || 0;
    const videos = posts
      .filter(
        (p) =>
          p.postType === 'video' &&
          p.id !== excludePostId &&
          p.media.some((m) => m.mediaType === 'video' && m.caption.trim().toLowerCase() !== 'reel') &&
          canSeePost(p, viewerId)
      )
      .map((p) => hydratePost(p, viewerId));
    return res.json({ videos, hasMore: false, nextOffset: videos.length });
  });

  app.get('/api/videos/history', requireMockAuth, (req: MockRequest, res) => {
    return res.json({ history: watchHistoryByUser.get(req.mockUser!.id) || [] });
  });

  app.post('/api/videos/:postId/history', requireMockAuth, (req: MockRequest, res) => {
    const list = watchHistoryByUser.get(req.mockUser!.id) || [];
    const postId = Number(req.params.postId);
    const filtered = list.filter((i) => i.postId !== postId);
    filtered.unshift({
      postId,
      progressSec: Number(req.body?.progressSec) || 0,
      durationSec: Number(req.body?.durationSec) || 0,
      updatedAt: new Date(),
    });
    watchHistoryByUser.set(req.mockUser!.id, filtered.slice(0, 50));
    return res.json({ success: true });
  });

  app.get('/api/playlists', requireMockAuth, (req: MockRequest, res) => {
    const mine = playlists.filter((p) => p.userId === req.mockUser!.id).map((p) => ({
      ...p,
      itemCount: p.postIds.length,
      createdAt: p.createdAt.toISOString(),
    }));
    return res.json({ playlists: mine });
  });

  app.post('/api/playlists', requireMockAuth, (req: MockRequest, res) => {
    const title = String(req.body?.title || '').trim();
    if (!title) return res.status(400).json({ error: 'Playlist title required' });
    const created: MockPlaylist = {
      id: nextId(),
      userId: req.mockUser!.id,
      title,
      description: String(req.body?.description || '').trim(),
      visibility: req.body?.visibility === 'public' ? 'public' : 'private',
      postIds: [],
      createdAt: new Date(),
    };
    playlists.unshift(created);
    return res.status(201).json({ playlist: { ...created, itemCount: 0, createdAt: created.createdAt.toISOString() } });
  });

  app.delete('/api/playlists/:id', requireMockAuth, (req: MockRequest, res) => {
    const idx = playlists.findIndex((p) => p.id === Number(req.params.id) && p.userId === req.mockUser!.id);
    if (idx !== -1) playlists.splice(idx, 1);
    return res.json({ success: true });
  });

  app.get('/api/downloads', requireMockAuth, (req: MockRequest, res) => {
    return res.json({ downloads: downloadsByUser.get(req.mockUser!.id) || [] });
  });
}
