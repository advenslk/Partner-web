import crypto from 'node:crypto';
import { getDb, withTransaction } from '../db/database.ts';

export function isYoutubeApiConfigured(): boolean {
  return Boolean(process.env.YOUTUBE_API_KEY && process.env.YOUTUBE_API_KEY.trim().length > 0);
}

/**
 * Automatically expires active campaigns whose backend-computed deadline has elapsed
 * without reaching the verified view target.
 */
export function syncExpiredYoutubeCampaigns(): number {
  const db = getDb();
  const expiredRows = db
    .prepare(
      `
      SELECT id, user_id, reference_code, required_views, verified_views, expires_at
      FROM youtube_campaigns
      WHERE status = 'Active'
        AND expires_at IS NOT NULL
        AND julianday(expires_at) <= julianday('now')
        AND verified_views < required_views
    `
    )
    .all() as Array<{
    id: string;
    user_id: string;
    reference_code: string;
    required_views: number;
    verified_views: number;
    expires_at: string;
  }>;

  if (expiredRows.length === 0) {
    return 0;
  }

  withTransaction(() => {
    const updateCampaign = db.prepare(
      `UPDATE youtube_campaigns SET status = 'Expired', updated_at = datetime('now') WHERE id = ? AND status = 'Active'`
    );
    const insertProgress = db.prepare(
      `
      INSERT INTO youtube_campaign_progress (id, campaign_id, actor_user_id, event_type, verified_views, note)
      VALUES (?, ?, NULL, 'CAMPAIGN_EXPIRED', ?, ?)
    `
    );
    const insertNotification = db.prepare(
      `
      INSERT INTO notifications (id, user_id, title, body, category, link_path)
      VALUES (?, ?, ?, ?, 'YOUTUBE_CAMPAIGN', '/portal/youtube')
    `
    );

    for (const row of expiredRows) {
      const info = updateCampaign.run(row.id);
      if (info.changes > 0) {
        insertProgress.run(
          crypto.randomUUID(),
          row.id,
          row.verified_views,
          `Campaign deadline expired on ${row.expires_at} with ${row.verified_views.toLocaleString()} of ${row.required_views.toLocaleString()} verified views.`
        );
        insertNotification.run(
          crypto.randomUUID(),
          row.user_id,
          `Campaign Expired (${row.reference_code})`,
          `Your YouTube Promotion campaign ${row.reference_code} reached its deadline with ${row.verified_views.toLocaleString()} verified views out of ${row.required_views.toLocaleString()} required.`
        );
      }
    }
  });

  return expiredRows.length;
}

export interface YouTubePublicVideoStats {
  videoId: string;
  viewCount: number;
  title: string;
  channelTitle: string;
}

/**
 * Optional YouTube Data API v3 lookup when YOUTUBE_API_KEY is configured.
 * Strictly validates the 11-character videoId and queries only googleapis.com.
 */
export async function fetchPublicYouTubeStatsIfConfigured(
  videoId: string
): Promise<YouTubePublicVideoStats | null> {
  const apiKey = process.env.YOUTUBE_API_KEY?.trim();
  if (!apiKey) {
    return null;
  }
  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) {
    return null;
  }

  try {
    const endpoint = new URL('https://www.googleapis.com/youtube/v3/videos');
    endpoint.searchParams.set('part', 'statistics,snippet');
    endpoint.searchParams.set('id', videoId);
    endpoint.searchParams.set('key', apiKey);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);

    const response = await fetch(endpoint.toString(), {
      method: 'GET',
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!response.ok) {
      return null;
    }

    const payload = (await response.json()) as {
      items?: Array<{
        id?: string;
        snippet?: { title?: string; channelTitle?: string };
        statistics?: { viewCount?: string };
      }>;
    };

    const item = payload.items?.[0];
    if (!item || !item.statistics?.viewCount) {
      return null;
    }

    const parsedViews = Number.parseInt(item.statistics.viewCount, 10);
    if (!Number.isFinite(parsedViews) || parsedViews < 0) {
      return null;
    }

    return {
      videoId,
      viewCount: parsedViews,
      title: item.snippet?.title || '',
      channelTitle: item.snippet?.channelTitle || '',
    };
  } catch {
    return null;
  }
}
