export interface YoutubeRewardTierSpec {
  id: string;
  slug: string;
  name: string;
  viewsLabel: string;
  minViews: number;
  maxViews: number;
  rewardRamGb: number;
  minDeadlineDays: number;
  maxDeadlineDays: number;
  badgeLabel: string;
  isFlagship: boolean;
  sortOrder: number;
}

export interface DeadlineMilestone {
  views: number;
  days: number;
}

export const DEADLINE_MILESTONES: DeadlineMilestone[] = [
  { views: 500, days: 4 },
  { views: 1000, days: 6 },
  { views: 1500, days: 8 },
  { views: 2000, days: 10 },
  { views: 5000, days: 12 },
  { views: 10000, days: 14 },
  { views: 20000, days: 16 },
  { views: 30000, days: 18 },
  { views: 60000, days: 20 },
];

export const YOUTUBE_CAMPAIGN_STATUSES = [
  'Pending Approval',
  'Active',
  'Completed',
  'Reward Pending',
  'Reward Claimed',
  'Expired',
  'Rejected',
  'Suspended',
] as const;

export type YoutubeCampaignStatus = (typeof YOUTUBE_CAMPAIGN_STATUSES)[number];

/**
 * Calculates the campaign completion deadline in whole days from a view target.
 * Uses exact milestone values and rounds up proportional interpolation between
 * the nearest surrounding milestones.
 */
export function calculateCampaignDeadlineDays(targetViews: number): number {
  if (!Number.isFinite(targetViews) || targetViews <= DEADLINE_MILESTONES[0].views) {
    return DEADLINE_MILESTONES[0].days;
  }
  const last = DEADLINE_MILESTONES[DEADLINE_MILESTONES.length - 1];
  if (targetViews >= last.views) {
    return last.days;
  }

  for (let i = 0; i < DEADLINE_MILESTONES.length - 1; i++) {
    const lower = DEADLINE_MILESTONES[i];
    const upper = DEADLINE_MILESTONES[i + 1];

    if (targetViews === lower.views) {
      return lower.days;
    }
    if (targetViews === upper.views) {
      return upper.days;
    }
    if (targetViews > lower.views && targetViews < upper.views) {
      const ratio = (targetViews - lower.views) / (upper.views - lower.views);
      const interpolated = lower.days + ratio * (upper.days - lower.days);
      return Math.ceil(interpolated);
    }
  }

  return last.days;
}

export const YOUTUBE_REWARD_TIERS: YoutubeRewardTierSpec[] = [
  {
    id: 'yt-tier-8gb',
    slug: '8gb-server',
    name: '8GB Server',
    viewsLabel: '500 – 1,000 Views',
    minViews: 500,
    maxViews: 1000,
    rewardRamGb: 8,
    minDeadlineDays: calculateCampaignDeadlineDays(500),
    maxDeadlineDays: calculateCampaignDeadlineDays(1000),
    badgeLabel: 'Starter Creator',
    isFlagship: false,
    sortOrder: 1,
  },
  {
    id: 'yt-tier-10gb',
    slug: '10gb-server',
    name: '10GB Server',
    viewsLabel: '1,000 – 1,500 Views',
    minViews: 1000,
    maxViews: 1500,
    rewardRamGb: 10,
    minDeadlineDays: calculateCampaignDeadlineDays(1000),
    maxDeadlineDays: calculateCampaignDeadlineDays(1500),
    badgeLabel: 'Rising Channel',
    isFlagship: false,
    sortOrder: 2,
  },
  {
    id: 'yt-tier-12gb',
    slug: '12gb-server',
    name: '12GB Server',
    viewsLabel: '1,500 – 2,000 Views',
    minViews: 1500,
    maxViews: 2000,
    rewardRamGb: 12,
    minDeadlineDays: calculateCampaignDeadlineDays(1500),
    maxDeadlineDays: calculateCampaignDeadlineDays(2000),
    badgeLabel: 'Creator Plus',
    isFlagship: false,
    sortOrder: 3,
  },
  {
    id: 'yt-tier-16gb',
    slug: '16gb-server',
    name: '16GB Server',
    viewsLabel: '2,000 – 3,000 Views',
    minViews: 2000,
    maxViews: 3000,
    rewardRamGb: 16,
    minDeadlineDays: calculateCampaignDeadlineDays(2000),
    maxDeadlineDays: calculateCampaignDeadlineDays(3000),
    badgeLabel: 'Growth Tier',
    isFlagship: false,
    sortOrder: 4,
  },
  {
    id: 'yt-tier-24gb',
    slug: '24gb-server',
    name: '24GB Server',
    viewsLabel: '3,000 – 5,000 Views',
    minViews: 3000,
    maxViews: 5000,
    rewardRamGb: 24,
    minDeadlineDays: calculateCampaignDeadlineDays(3000),
    maxDeadlineDays: calculateCampaignDeadlineDays(5000),
    badgeLabel: 'Community Cluster',
    isFlagship: false,
    sortOrder: 5,
  },
  {
    id: 'yt-tier-28gb',
    slug: '28gb-server',
    name: '28GB Server',
    viewsLabel: '5,000 – 10,000 Views',
    minViews: 5000,
    maxViews: 10000,
    rewardRamGb: 28,
    minDeadlineDays: calculateCampaignDeadlineDays(5000),
    maxDeadlineDays: calculateCampaignDeadlineDays(10000),
    badgeLabel: 'Partner Pro',
    isFlagship: false,
    sortOrder: 6,
  },
  {
    id: 'yt-tier-32gb',
    slug: '32gb-server',
    name: '32GB Server',
    viewsLabel: '10,000 – 20,000 Views',
    minViews: 10000,
    maxViews: 20000,
    rewardRamGb: 32,
    minDeadlineDays: calculateCampaignDeadlineDays(10000),
    maxDeadlineDays: calculateCampaignDeadlineDays(20000),
    badgeLabel: 'Studio Node',
    isFlagship: false,
    sortOrder: 7,
  },
  {
    id: 'yt-tier-36gb',
    slug: '36gb-server',
    name: '36GB Server',
    viewsLabel: '20,000 – 30,000 Views',
    minViews: 20000,
    maxViews: 30000,
    rewardRamGb: 36,
    minDeadlineDays: calculateCampaignDeadlineDays(20000),
    maxDeadlineDays: calculateCampaignDeadlineDays(30000),
    badgeLabel: 'Network Scale',
    isFlagship: false,
    sortOrder: 8,
  },
  {
    id: 'yt-tier-40gb',
    slug: '40gb-server',
    name: '40GB Server',
    viewsLabel: '30,000 – 40,000 Views',
    minViews: 30000,
    maxViews: 40000,
    rewardRamGb: 40,
    minDeadlineDays: calculateCampaignDeadlineDays(30000),
    maxDeadlineDays: calculateCampaignDeadlineDays(40000),
    badgeLabel: 'Enterprise Cluster',
    isFlagship: false,
    sortOrder: 9,
  },
  {
    id: 'yt-tier-44gb',
    slug: '44gb-server',
    name: '44GB Server',
    viewsLabel: '40,000 – 50,000 Views',
    minViews: 40000,
    maxViews: 50000,
    rewardRamGb: 44,
    minDeadlineDays: calculateCampaignDeadlineDays(40000),
    maxDeadlineDays: calculateCampaignDeadlineDays(50000),
    badgeLabel: 'Premier Network',
    isFlagship: false,
    sortOrder: 10,
  },
  {
    id: 'yt-tier-48gb',
    slug: '48gb-server',
    name: '48GB Server',
    viewsLabel: '50,000 – 60,000 Views',
    minViews: 50000,
    maxViews: 60000,
    rewardRamGb: 48,
    minDeadlineDays: calculateCampaignDeadlineDays(50000),
    maxDeadlineDays: calculateCampaignDeadlineDays(60000),
    badgeLabel: 'Flagship Highest Reward',
    isFlagship: true,
    sortOrder: 11,
  },
];

const YOUTUBE_VIDEO_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
]);

const YOUTUBE_CHANNEL_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
]);

export function parseYouTubeVideoId(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    if (!YOUTUBE_VIDEO_HOSTS.has(host)) {
      return null;
    }

    let candidate: string | null = null;
    if (host === 'youtu.be') {
      candidate = parsed.pathname.split('/').filter(Boolean)[0] || null;
    } else if (parsed.pathname === '/watch') {
      candidate = parsed.searchParams.get('v');
    } else {
      const parts = parsed.pathname.split('/').filter(Boolean);
      if (parts.length >= 2 && ['shorts', 'embed', 'live', 'v'].includes(parts[0])) {
        candidate = parts[1];
      }
    }

    if (!candidate || !/^[A-Za-z0-9_-]{11}$/.test(candidate)) {
      return null;
    }
    return candidate;
  } catch {
    return null;
  }
}

export function isValidYouTubeChannelUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false;
    }
    if (!YOUTUBE_CHANNEL_HOSTS.has(parsed.hostname.toLowerCase())) {
      return false;
    }
    const pathname = parsed.pathname.trim();
    if (pathname === '/' || pathname.length < 2) {
      return false;
    }
    return (
      pathname.startsWith('/@') ||
      pathname.startsWith('/channel/') ||
      pathname.startsWith('/c/') ||
      pathname.startsWith('/user/')
    );
  } catch {
    return false;
  }
}

export function isValidSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function getCampaignProgressStats(input: {
  verifiedViews: number;
  requiredViews: number;
  deadlineDays: number;
  expiresAt: string | null;
  status: string;
}) {
  const safeRequired = Math.max(1, input.requiredViews);
  const safeVerified = Math.max(0, input.verifiedViews);
  const progressPercent = Math.min(100, Math.round((safeVerified / safeRequired) * 100));
  const remainingViews = Math.max(0, safeRequired - safeVerified);

  let remainingDays = input.deadlineDays;
  let isPastDeadline = false;

  if (input.expiresAt) {
    const expiresMs = new Date(input.expiresAt).getTime();
    const diffMs = expiresMs - Date.now();
    if (diffMs <= 0) {
      remainingDays = 0;
      isPastDeadline = true;
    } else {
      remainingDays = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
    }
  } else if (input.status === 'Expired') {
    remainingDays = 0;
    isPastDeadline = true;
  }

  return {
    progressPercent,
    remainingViews,
    remainingDays,
    isPastDeadline,
  };
}
