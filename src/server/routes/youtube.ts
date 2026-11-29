import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { getDb, withTransaction } from '../db/database.ts';
import {
  type AuthedRequest,
  getClientIp,
  rateLimit,
  requireAuth,
  verifyCsrf,
  writeAuditLog,
} from '../middleware/security.ts';
import { privateDocumentUpload } from '../services/upload.ts';
import {
  fetchPublicYouTubeStatsIfConfigured,
  isYoutubeApiConfigured,
  syncExpiredYoutubeCampaigns,
} from '../services/youtube.ts';
import {
  calculateCampaignDeadlineDays,
  DEADLINE_MILESTONES,
  isValidSafeHttpUrl,
  isValidYouTubeChannelUrl,
  parseYouTubeVideoId,
} from '../../shared/youtubeProgram.ts';

const router = Router();

router.get('/program', (_req, res) => {
  const db = getDb();
  const tiers = db
    .prepare(
      `
      SELECT id, slug, name, views_label, min_views, max_views, reward_ram_gb,
             min_deadline_days, max_deadline_days, badge_label, is_flagship, sort_order
      FROM youtube_reward_tiers
      WHERE is_active = 1
      ORDER BY sort_order ASC
    `
    )
    .all();

  res.json({
    tiers,
    milestones: DEADLINE_MILESTONES,
    youtubeApiConfigured: isYoutubeApiConfigured(),
  });
});

router.get('/dashboard', requireAuth, (req: AuthedRequest, res) => {
  if (!req.authUser) return;
  syncExpiredYoutubeCampaigns();

  const db = getDb();
  const campaigns = db
    .prepare(
      `
      SELECT
        yc.*,
        yt.name as tier_name,
        yt.slug as tier_slug,
        yt.views_label as tier_views_label,
        yt.badge_label as tier_badge_label,
        yt.is_flagship as tier_is_flagship,
        o.name as organization_name,
        rc.id as claim_id,
        rc.status as claim_status,
        rc.preferred_region as claim_preferred_region,
        rc.server_purpose as claim_server_purpose,
        rc.assigned_server_name,
        rc.assigned_server_node,
        rc.assigned_server_specs,
        rc.provisioning_url,
        rc.admin_note as claim_admin_note,
        rc.approved_at as claim_approved_at,
        rc.delivered_at as claim_delivered_at
      FROM youtube_campaigns yc
      JOIN youtube_reward_tiers yt ON yt.id = yc.tier_id
      LEFT JOIN organizations o ON o.id = yc.organization_id
      LEFT JOIN youtube_reward_claims rc ON rc.campaign_id = yc.id
      WHERE yc.user_id = ?
      ORDER BY yc.created_at DESC
    `
    )
    .all(req.authUser.id) as Array<Record<string, unknown>>;

  const verifications = db
    .prepare(
      `
      SELECT
        yv.*,
        yc.reference_code,
        d.original_filename as proof_filename
      FROM youtube_view_verifications yv
      JOIN youtube_campaigns yc ON yc.id = yv.campaign_id
      LEFT JOIN documents d ON d.id = yv.proof_document_id
      WHERE yv.submitted_by_user_id = ?
      ORDER BY yv.created_at DESC
      LIMIT 60
    `
    )
    .all(req.authUser.id);

  const progressHistory = db
    .prepare(
      `
      SELECT ycp.*, yc.reference_code
      FROM youtube_campaign_progress ycp
      JOIN youtube_campaigns yc ON yc.id = ycp.campaign_id
      WHERE yc.user_id = ?
      ORDER BY ycp.created_at DESC
      LIMIT 80
    `
    )
    .all(req.authUser.id);

  const claims = db
    .prepare(
      `
      SELECT rc.*, yc.reference_code, yc.youtube_video_url, yc.required_views, yc.verified_views
      FROM youtube_reward_claims rc
      JOIN youtube_campaigns yc ON yc.id = rc.campaign_id
      WHERE rc.user_id = ?
      ORDER BY rc.created_at DESC
    `
    )
    .all(req.authUser.id);

  let totalActiveCampaigns = 0;
  let completedCampaigns = 0;
  let totalViewsEarned = 0;
  let totalRamRewardsEarned = 0;

  for (const c of campaigns) {
    const status = String(c.status);
    if (status === 'Active') {
      totalActiveCampaigns += 1;
    }
    if (status === 'Completed' || status === 'Reward Pending' || status === 'Reward Claimed') {
      completedCampaigns += 1;
    }
    if (status === 'Reward Claimed') {
      totalRamRewardsEarned += Number(c.reward_ram_gb || 0);
    }
    totalViewsEarned += Number(c.verified_views || 0);
  }

  res.json({
    summary: {
      totalActiveCampaigns,
      completedCampaigns,
      totalViewsEarned,
      totalRamRewardsEarned,
      totalCampaigns: campaigns.length,
    },
    campaigns,
    verifications,
    progressHistory,
    claims,
  });
});

const createCampaignSchema = z.object({
  tierId: z.string().trim().min(2).max(60),
  requiredViews: z.number().int().min(500).max(60000),
  youtubeVideoUrl: z.string().trim().min(10).max(300),
  youtubeChannelUrl: z.string().trim().min(10).max(300),
  promotionDescription: z.string().trim().min(20).max(2000),
});

router.post(
  '/campaigns',
  requireAuth,
  verifyCsrf,
  rateLimit(15, 15 * 60 * 1000),
  (req: AuthedRequest, res) => {
    if (!req.authUser) return;

    const parsed = createCampaignSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Please complete all required campaign fields accurately.',
        details: parsed.error.flatten(),
      });
      return;
    }

    const d = parsed.data;
    const videoId = parseYouTubeVideoId(d.youtubeVideoUrl);
    if (!videoId) {
      res.status(400).json({
        error: 'Please enter a valid YouTube video URL (youtube.com/watch?v=..., youtu.be/..., or youtube.com/shorts/...).',
      });
      return;
    }

    if (!isValidYouTubeChannelUrl(d.youtubeChannelUrl)) {
      res.status(400).json({
        error: 'Please enter a valid YouTube channel URL (e.g. https://www.youtube.com/@yourchannel).',
      });
      return;
    }

    const db = getDb();
    const tier = db
      .prepare('SELECT * FROM youtube_reward_tiers WHERE id = ? AND is_active = 1')
      .get(d.tierId) as
      | {
          id: string;
          name: string;
          min_views: number;
          max_views: number;
          reward_ram_gb: number;
        }
      | undefined;

    if (!tier) {
      res.status(400).json({ error: 'Selected reward tier is invalid or unavailable.' });
      return;
    }

    if (d.requiredViews < tier.min_views || d.requiredViews > tier.max_views) {
      res.status(400).json({
        error: `Selected view target must be between ${tier.min_views.toLocaleString()} and ${tier.max_views.toLocaleString()} views for ${tier.name}.`,
      });
      return;
    }

    // Strictly calculate deadline & reward RAM server-side
    const authoritativeRamGb = tier.reward_ram_gb;
    const authoritativeDeadlineDays = calculateCampaignDeadlineDays(d.requiredViews);

    const userOrg = db
      .prepare('SELECT id FROM organizations WHERE owner_user_id = ? LIMIT 1')
      .get(req.authUser.id) as { id: string } | undefined;

    const year = new Date().getFullYear();
    const countRow = db.prepare('SELECT COUNT(*) as total FROM youtube_campaigns').get() as {
      total: number;
    };
    const referenceCode = `HX-YT-${year}-${String(countRow.total + 1).padStart(5, '0')}`;
    const campaignId = crypto.randomUUID();

    withTransaction(() => {
      db.prepare(
        `
        INSERT INTO youtube_campaigns (
          id, reference_code, user_id, organization_id, tier_id,
          youtube_video_url, youtube_video_id, youtube_channel_url, promotion_description,
          required_views, reward_ram_gb, deadline_days, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending Approval')
      `
      ).run(
        campaignId,
        referenceCode,
        req.authUser!.id,
        userOrg?.id || null,
        tier.id,
        d.youtubeVideoUrl.trim(),
        videoId,
        d.youtubeChannelUrl.trim(),
        d.promotionDescription.trim(),
        d.requiredViews,
        authoritativeRamGb,
        authoritativeDeadlineDays
      );

      db.prepare(
        `
        INSERT INTO youtube_campaign_progress (id, campaign_id, actor_user_id, event_type, reported_views, verified_views, note)
        VALUES (?, ?, ?, 'APPLICATION_SUBMITTED', 0, 0, ?)
      `
      ).run(
        crypto.randomUUID(),
        campaignId,
        req.authUser!.id,
        `Campaign submitted for ${tier.name} (${d.requiredViews.toLocaleString()} views target · ${authoritativeDeadlineDays} days deadline upon approval).`
      );

      db.prepare(
        `
        INSERT INTO notifications (id, user_id, title, body, category, link_path)
        VALUES (?, ?, ?, ?, 'YOUTUBE_CAMPAIGN', '/portal/youtube')
      `
      ).run(
        crypto.randomUUID(),
        req.authUser!.id,
        `YouTube Promotion Submitted (${referenceCode})`,
        `Your application for ${tier.name} (${d.requiredViews.toLocaleString()} views) is pending administrator approval.`
      );
    });

    writeAuditLog({
      actorUserId: req.authUser.id,
      actorEmail: req.authUser.email,
      action: 'YOUTUBE_CAMPAIGN_SUBMITTED',
      entityType: 'youtube_campaign',
      entityId: campaignId,
      details: {
        referenceCode,
        tierId: tier.id,
        requiredViews: d.requiredViews,
        rewardRamGb: authoritativeRamGb,
        deadlineDays: authoritativeDeadlineDays,
      },
      ipAddress: getClientIp(req),
    });

    res.status(201).json({
      message: `YouTube promotion application ${referenceCode} submitted successfully and is awaiting administrator review.`,
      campaignId,
      referenceCode,
      status: 'Pending Approval',
      rewardRamGb: authoritativeRamGb,
      deadlineDays: authoritativeDeadlineDays,
    });
  }
);

router.post(
  '/campaigns/:id/progress',
  requireAuth,
  verifyCsrf,
  rateLimit(25, 15 * 60 * 1000),
  privateDocumentUpload.single('proofFile'),
  async (req: AuthedRequest, res) => {
    if (!req.authUser) return;
    syncExpiredYoutubeCampaigns();

    const db = getDb();
    const campaign = db
      .prepare('SELECT * FROM youtube_campaigns WHERE id = ? AND user_id = ?')
      .get(req.params.id, req.authUser.id) as
      | {
          id: string;
          reference_code: string;
          user_id: string;
          organization_id: string | null;
          youtube_video_url: string;
          youtube_video_id: string;
          required_views: number;
          verified_views: number;
          status: string;
          expires_at: string | null;
        }
      | undefined;

    if (!campaign) {
      res.status(404).json({ error: 'Promotion campaign not found.' });
      return;
    }

    if (campaign.status !== 'Active') {
      res.status(400).json({
        error: `Progress updates can only be submitted while a campaign is Active (current status: ${campaign.status}).`,
      });
      return;
    }

    const rawViews = Number(req.body?.submittedViews);
    if (!Number.isInteger(rawViews) || rawViews < 0 || rawViews > 50_000_000) {
      res.status(400).json({ error: 'Submitted view count must be a valid non-negative integer.' });
      return;
    }

    const proofUrl = String(req.body?.proofUrl || '').trim();
    if (proofUrl && !isValidSafeHttpUrl(proofUrl)) {
      res.status(400).json({ error: 'Proof URL must start with http:// or https://.' });
      return;
    }

    const submittedVideoUrl = String(req.body?.youtubeVideoUrl || campaign.youtube_video_url).trim();
    const parsedVid = parseYouTubeVideoId(submittedVideoUrl);
    if (!parsedVid) {
      res.status(400).json({ error: 'Please provide a valid YouTube video URL.' });
      return;
    }

    const creatorNote = String(req.body?.creatorNote || '').trim().slice(0, 1500);
    const requestCompletion =
      req.body?.requestCompletion === true || req.body?.requestCompletion === 'true';

    // Optional YouTube Data API public count lookup (never generates fake numbers)
    const apiStats = await fetchPublicYouTubeStatsIfConfigured(parsedVid);

    const verificationId = crypto.randomUUID();
    let proofDocId: string | null = null;

    withTransaction(() => {
      if (req.file) {
        proofDocId = crypto.randomUUID();
        db.prepare(
          `
          INSERT INTO documents (
            id, organization_id, application_id, uploaded_by_user_id, category,
            original_filename, stored_filename, mime_type, size_bytes, access_scope
          ) VALUES (?, ?, NULL, ?, 'Supporting Documents', ?, ?, ?, ?, 'PARTNER_AND_ADMIN')
        `
        ).run(
          proofDocId,
          campaign.organization_id,
          req.authUser!.id,
          req.file.originalname,
          req.file.filename,
          req.file.mimetype,
          req.file.size
        );
        db.prepare(
          `INSERT INTO document_audit_logs (id, document_id, user_id, action, ip_address) VALUES (?, ?, ?, 'UPLOAD', ?)`
        ).run(crypto.randomUUID(), proofDocId, req.authUser!.id, getClientIp(req));
      }

      db.prepare(
        `
        INSERT INTO youtube_view_verifications (
          id, campaign_id, submitted_by_user_id, youtube_video_url,
          submitted_views, api_fetched_views, proof_url, proof_document_id,
          creator_note, request_completion, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending')
      `
      ).run(
        verificationId,
        campaign.id,
        req.authUser!.id,
        submittedVideoUrl,
        rawViews,
        apiStats ? apiStats.viewCount : null,
        proofUrl || null,
        proofDocId,
        creatorNote || null,
        requestCompletion ? 1 : 0
      );

      db.prepare(
        `
        UPDATE youtube_campaigns SET
          reported_views = ?,
          youtube_video_url = ?,
          youtube_video_id = ?,
          updated_at = datetime('now')
        WHERE id = ?
      `
      ).run(rawViews, submittedVideoUrl, parsedVid, campaign.id);

      db.prepare(
        `
        INSERT INTO youtube_campaign_progress (id, campaign_id, actor_user_id, event_type, reported_views, verified_views, note)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `
      ).run(
        crypto.randomUUID(),
        campaign.id,
        req.authUser!.id,
        requestCompletion ? 'COMPLETION_REQUESTED' : 'PROGRESS_SUBMITTED',
        rawViews,
        campaign.verified_views,
        creatorNote ||
          (requestCompletion
            ? `Creator requested completion verification with ${rawViews.toLocaleString()} reported views.`
            : `Creator submitted view count proof (${rawViews.toLocaleString()} reported views).`)
      );
    });

    writeAuditLog({
      actorUserId: req.authUser.id,
      actorEmail: req.authUser.email,
      action: requestCompletion ? 'YOUTUBE_COMPLETION_REQUESTED' : 'YOUTUBE_PROGRESS_SUBMITTED',
      entityType: 'youtube_campaign',
      entityId: campaign.id,
      details: {
        referenceCode: campaign.reference_code,
        submittedViews: rawViews,
        apiFetchedViews: apiStats?.viewCount ?? null,
      },
      ipAddress: getClientIp(req),
    });

    res.status(201).json({
      message: requestCompletion
        ? 'Completion verification request submitted. An administrator will verify your views shortly.'
        : 'View progress and proof submitted for administrator verification.',
      verificationId,
    });
  }
);

router.post('/campaigns/:id/claim', requireAuth, verifyCsrf, (req: AuthedRequest, res) => {
  if (!req.authUser) return;
  syncExpiredYoutubeCampaigns();

  const schema = z.object({
    preferredRegion: z.string().trim().min(2).max(80),
    serverPurpose: z.string().trim().min(5).max(500),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please specify your preferred server region and intended server purpose.' });
    return;
  }

  const db = getDb();
  const campaign = db
    .prepare('SELECT * FROM youtube_campaigns WHERE id = ? AND user_id = ?')
    .get(req.params.id, req.authUser.id) as
    | {
        id: string;
        reference_code: string;
        user_id: string;
        reward_ram_gb: number;
        required_views: number;
        verified_views: number;
        status: string;
      }
    | undefined;

  if (!campaign) {
    res.status(404).json({ error: 'Promotion campaign not found.' });
    return;
  }

  if (campaign.status !== 'Completed') {
    res.status(400).json({
      error: `Reward claims can only be submitted for Completed campaigns (current status: ${campaign.status}).`,
    });
    return;
  }

  if (campaign.verified_views < campaign.required_views) {
    res.status(400).json({
      error: 'Verified views have not yet met the required campaign target.',
    });
    return;
  }

  const d = parsed.data;
  const claimId = crypto.randomUUID();

  withTransaction(() => {
    const existingClaim = db
      .prepare('SELECT id FROM youtube_reward_claims WHERE campaign_id = ?')
      .get(campaign.id) as { id: string } | undefined;

    if (existingClaim) {
      db.prepare(
        `
        UPDATE youtube_reward_claims SET
          preferred_region = ?, server_purpose = ?, status = 'Pending', updated_at = datetime('now')
        WHERE id = ?
      `
      ).run(d.preferredRegion, d.serverPurpose, existingClaim.id);
    } else {
      db.prepare(
        `
        INSERT INTO youtube_reward_claims (id, campaign_id, user_id, reward_ram_gb, preferred_region, server_purpose, status)
        VALUES (?, ?, ?, ?, ?, ?, 'Pending')
      `
      ).run(
        claimId,
        campaign.id,
        req.authUser!.id,
        campaign.reward_ram_gb,
        d.preferredRegion,
        d.serverPurpose
      );
    }

    db.prepare(
      `UPDATE youtube_campaigns SET status = 'Reward Pending', updated_at = datetime('now') WHERE id = ?`
    ).run(campaign.id);

    db.prepare(
      `
      INSERT INTO youtube_campaign_progress (id, campaign_id, actor_user_id, event_type, verified_views, note)
      VALUES (?, ?, ?, 'REWARD_CLAIM_SUBMITTED', ?, ?)
    `
    ).run(
      crypto.randomUUID(),
      campaign.id,
      req.authUser!.id,
      campaign.verified_views,
      `Creator submitted ${campaign.reward_ram_gb}GB server reward claim (${d.preferredRegion}).`
    );

    db.prepare(
      `
      INSERT INTO notifications (id, user_id, title, body, category, link_path)
      VALUES (?, ?, ?, ?, 'YOUTUBE_REWARD', '/portal/youtube')
    `
    ).run(
      crypto.randomUUID(),
      req.authUser!.id,
      `Reward Claim Submitted (${campaign.reference_code})`,
      `Your ${campaign.reward_ram_gb}GB server reward request is queued for administrator provisioning.`
    );
  });

  writeAuditLog({
    actorUserId: req.authUser.id,
    actorEmail: req.authUser.email,
    action: 'YOUTUBE_REWARD_CLAIM_SUBMITTED',
    entityType: 'youtube_campaign',
    entityId: campaign.id,
    details: {
      referenceCode: campaign.reference_code,
      rewardRamGb: campaign.reward_ram_gb,
      preferredRegion: d.preferredRegion,
    },
    ipAddress: getClientIp(req),
  });

  res.status(201).json({
    message: `Reward claim for ${campaign.reward_ram_gb}GB Server submitted and awaiting administrator provisioning.`,
  });
});

router.post('/claims/:claimId/confirm-delivery', requireAuth, verifyCsrf, (req: AuthedRequest, res) => {
  if (!req.authUser) return;
  const db = getDb();
  const claim = db
    .prepare(
      `
      SELECT rc.*, yc.reference_code
      FROM youtube_reward_claims rc
      JOIN youtube_campaigns yc ON yc.id = rc.campaign_id
      WHERE rc.id = ? AND rc.user_id = ?
    `
    )
    .get(req.params.claimId, req.authUser.id) as
    | {
        id: string;
        campaign_id: string;
        reference_code: string;
        status: string;
        reward_ram_gb: number;
      }
    | undefined;

  if (!claim) {
    res.status(404).json({ error: 'Reward claim not found.' });
    return;
  }

  if (claim.status !== 'Approved') {
    res.status(400).json({ error: 'This reward must be approved and assigned by an administrator before claiming.' });
    return;
  }

  withTransaction(() => {
    db.prepare(
      `UPDATE youtube_reward_claims SET status = 'Delivered', delivered_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`
    ).run(claim.id);

    db.prepare(
      `UPDATE youtube_campaigns SET status = 'Reward Claimed', updated_at = datetime('now') WHERE id = ?`
    ).run(claim.campaign_id);

    db.prepare(
      `
      INSERT INTO youtube_campaign_progress (id, campaign_id, actor_user_id, event_type, note)
      VALUES (?, ?, ?, 'REWARD_CLAIMED', ?)
    `
    ).run(
      crypto.randomUUID(),
      claim.campaign_id,
      req.authUser!.id,
      `Creator claimed their approved ${claim.reward_ram_gb}GB server reward.`
    );
  });

  writeAuditLog({
    actorUserId: req.authUser.id,
    actorEmail: req.authUser.email,
    action: 'YOUTUBE_REWARD_CLAIMED_BY_CREATOR',
    entityType: 'youtube_reward_claim',
    entityId: claim.id,
    details: { referenceCode: claim.reference_code, rewardRamGb: claim.reward_ram_gb },
    ipAddress: getClientIp(req),
  });

  res.json({ message: 'Reward claimed and marked as delivered!' });
});

export default router;
