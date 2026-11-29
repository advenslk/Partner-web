import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { getDb, withTransaction } from '../db/database.ts';
import {
  type AuthedRequest,
  getClientIp,
  requireAuth,
  requireRole,
  STAFF_ROLES,
  verifyCsrf,
  writeAuditLog,
} from '../middleware/security.ts';
import {
  fetchPublicYouTubeStatsIfConfigured,
  syncExpiredYoutubeCampaigns,
} from '../services/youtube.ts';
import { isValidSafeHttpUrl } from '../../shared/youtubeProgram.ts';

const router = Router();
router.use(requireAuth, requireRole(STAFF_ROLES), verifyCsrf);

router.get('/overview', (req: AuthedRequest, res) => {
  syncExpiredYoutubeCampaigns();
  const db = getDb();

  const q = String(req.query.q || '').trim().toLowerCase();
  const status = String(req.query.status || 'ALL').trim();
  const tierId = String(req.query.tierId || 'ALL').trim();
  const sortBy = String(req.query.sortBy || 'newest').trim();
  const page = Math.max(1, Number.parseInt(String(req.query.page || '1'), 10) || 1);
  const pageSize = Math.min(50, Math.max(5, Number.parseInt(String(req.query.pageSize || '10'), 10) || 10));

  const whereParts: string[] = ['1=1'];
  const params: Array<string | number> = [];

  if (status && status !== 'ALL') {
    whereParts.push('yc.status = ?');
    params.push(status);
  }
  if (tierId && tierId !== 'ALL') {
    whereParts.push('yc.tier_id = ?');
    params.push(tierId);
  }
  if (q) {
    whereParts.push(
      '(lower(yc.reference_code) LIKE ? OR lower(u.full_name) LIKE ? OR lower(u.email) LIKE ? OR lower(yc.youtube_video_url) LIKE ? OR lower(yc.youtube_channel_url) LIKE ?)'
    );
    const like = `%${q}%`;
    params.push(like, like, like, like, like);
  }

  const whereSql = whereParts.join(' AND ');

  let orderSql = 'yc.created_at DESC';
  if (sortBy === 'deadline') {
    orderSql = "CASE WHEN yc.expires_at IS NULL THEN 1 ELSE 0 END, yc.expires_at ASC";
  } else if (sortBy === 'ram_desc') {
    orderSql = 'yc.reward_ram_gb DESC, yc.created_at DESC';
  } else if (sortBy === 'views_desc') {
    orderSql = 'yc.verified_views DESC, yc.reported_views DESC';
  } else if (sortBy === 'oldest') {
    orderSql = 'yc.created_at ASC';
  }

  const totalRow = db
    .prepare(
      `
      SELECT COUNT(*) as total
      FROM youtube_campaigns yc
      JOIN users u ON u.id = yc.user_id
      WHERE ${whereSql}
    `
    )
    .get(...params) as { total: number };

  const totalCount = totalRow.total;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const safePage = Math.min(page, totalPages);
  const offset = (safePage - 1) * pageSize;

  const campaigns = db
    .prepare(
      `
      SELECT
        yc.*,
        u.full_name as creator_name,
        u.email as creator_email,
        o.name as organization_name,
        yt.name as tier_name,
        yt.views_label as tier_views_label,
        yt.is_flagship as tier_is_flagship,
        rc.id as claim_id,
        rc.status as claim_status,
        rc.assigned_server_name,
        (SELECT COUNT(*) FROM youtube_view_verifications yv WHERE yv.campaign_id = yc.id AND yv.status = 'Pending') as pending_verifications_count
      FROM youtube_campaigns yc
      JOIN users u ON u.id = yc.user_id
      JOIN youtube_reward_tiers yt ON yt.id = yc.tier_id
      LEFT JOIN organizations o ON o.id = yc.organization_id
      LEFT JOIN youtube_reward_claims rc ON rc.campaign_id = yc.id
      WHERE ${whereSql}
      ORDER BY ${orderSql}
      LIMIT ? OFFSET ?
    `
    )
    .all(...params, pageSize, offset);

  const metricsRows = db
    .prepare(`SELECT status, COUNT(*) as count, COALESCE(SUM(verified_views), 0) as views, COALESCE(SUM(reward_ram_gb), 0) as ram FROM youtube_campaigns GROUP BY status`)
    .all() as Array<{ status: string; count: number; views: number; ram: number }>;

  const statusMap: Record<string, number> = {};
  let totalAllCampaigns = 0;
  let totalVerifiedViews = 0;
  let totalDeliveredRamGb = 0;

  for (const r of metricsRows) {
    statusMap[r.status] = r.count;
    totalAllCampaigns += r.count;
    totalVerifiedViews += r.views;
    if (r.status === 'Reward Claimed') {
      totalDeliveredRamGb += r.ram;
    }
  }

  const pendingVerifications = db
    .prepare(`SELECT COUNT(*) as count FROM youtube_view_verifications WHERE status = 'Pending'`)
    .get() as { count: number };

  const pendingClaims = db
    .prepare(`SELECT COUNT(*) as count FROM youtube_reward_claims WHERE status IN ('Pending', 'Approved')`)
    .get() as { count: number };

  const tiers = db
    .prepare(`SELECT id, name, views_label, reward_ram_gb FROM youtube_reward_tiers ORDER BY sort_order ASC`)
    .all();

  res.json({
    metrics: {
      totalCampaigns: totalAllCampaigns,
      pendingApproval: statusMap['Pending Approval'] || 0,
      activeCampaigns: statusMap['Active'] || 0,
      completedCampaigns: (statusMap['Completed'] || 0) + (statusMap['Reward Pending'] || 0) + (statusMap['Reward Claimed'] || 0),
      pendingVerifications: pendingVerifications.count,
      pendingClaims: pendingClaims.count,
      totalVerifiedViews,
      totalDeliveredRamGb,
    },
    campaigns,
    tiers,
    pagination: {
      page: safePage,
      pageSize,
      totalCount,
      totalPages,
    },
  });
});

router.get('/campaigns/:id', async (req: AuthedRequest, res) => {
  syncExpiredYoutubeCampaigns();
  const db = getDb();
  const campaign = db
    .prepare(
      `
      SELECT
        yc.*,
        u.full_name as creator_name,
        u.email as creator_email,
        o.name as organization_name,
        yt.name as tier_name,
        yt.views_label as tier_views_label,
        yt.badge_label as tier_badge_label,
        yt.is_flagship as tier_is_flagship
      FROM youtube_campaigns yc
      JOIN users u ON u.id = yc.user_id
      JOIN youtube_reward_tiers yt ON yt.id = yc.tier_id
      LEFT JOIN organizations o ON o.id = yc.organization_id
      WHERE yc.id = ?
    `
    )
    .get(req.params.id) as Record<string, unknown> | undefined;

  if (!campaign) {
    res.status(404).json({ error: 'Campaign not found.' });
    return;
  }

  const verifications = db
    .prepare(
      `
      SELECT
        yv.*,
        d.original_filename as proof_filename,
        v.full_name as verifier_name
      FROM youtube_view_verifications yv
      LEFT JOIN documents d ON d.id = yv.proof_document_id
      LEFT JOIN users v ON v.id = yv.verified_by_user_id
      WHERE yv.campaign_id = ?
      ORDER BY yv.created_at DESC
    `
    )
    .all(req.params.id);

  const progress = db
    .prepare(
      `
      SELECT ycp.*, u.full_name as actor_name
      FROM youtube_campaign_progress ycp
      LEFT JOIN users u ON u.id = ycp.actor_user_id
      WHERE ycp.campaign_id = ?
      ORDER BY ycp.created_at DESC
    `
    )
    .all(req.params.id);

  const claim = db
    .prepare(
      `
      SELECT rc.*, u.full_name as reviewer_name
      FROM youtube_reward_claims rc
      LEFT JOIN users u ON u.id = rc.reviewed_by_user_id
      WHERE rc.campaign_id = ?
    `
    )
    .get(req.params.id);

  const liveApiStats = await fetchPublicYouTubeStatsIfConfigured(String(campaign.youtube_video_id));

  res.json({
    campaign,
    verifications,
    progress,
    claim: claim || null,
    liveApiStats,
  });
});

router.patch('/campaigns/:id/approve', (req: AuthedRequest, res) => {
  if (!req.authUser) return;
  const adminNote = String(req.body?.adminNote || '').trim().slice(0, 1500);
  const db = getDb();

  const campaign = db
    .prepare('SELECT * FROM youtube_campaigns WHERE id = ?')
    .get(req.params.id) as
    | {
        id: string;
        user_id: string;
        reference_code: string;
        status: string;
        deadline_days: number;
        required_views: number;
        reward_ram_gb: number;
      }
    | undefined;

  if (!campaign) {
    res.status(404).json({ error: 'Campaign not found.' });
    return;
  }

  if (campaign.status !== 'Pending Approval') {
    res.status(400).json({ error: `Only campaigns with status Pending Approval can be approved (current: ${campaign.status}).` });
    return;
  }

  // Compute start & expiration strictly on backend at activation time
  const startedAt = new Date();
  const expiresAt = new Date(startedAt.getTime() + campaign.deadline_days * 24 * 60 * 60 * 1000);
  const startedIso = startedAt.toISOString();
  const expiresIso = expiresAt.toISOString();

  withTransaction(() => {
    db.prepare(
      `
      UPDATE youtube_campaigns SET
        status = 'Active',
        started_at = ?,
        expires_at = ?,
        reviewed_by_user_id = ?,
        admin_note = COALESCE(NULLIF(?, ''), admin_note),
        updated_at = datetime('now')
      WHERE id = ?
    `
    ).run(startedIso, expiresIso, req.authUser!.id, adminNote, campaign.id);

    db.prepare(
      `
      INSERT INTO youtube_campaign_progress (id, campaign_id, actor_user_id, event_type, verified_views, note)
      VALUES (?, ?, ?, 'CAMPAIGN_APPROVED', 0, ?)
    `
    ).run(
      crypto.randomUUID(),
      campaign.id,
      req.authUser!.id,
      adminNote ||
        `Campaign approved and activated. ${campaign.deadline_days}-day deadline runs until ${expiresIso.slice(0, 10)}.`
    );

    db.prepare(
      `
      INSERT INTO notifications (id, user_id, title, body, category, link_path)
      VALUES (?, ?, ?, ?, 'YOUTUBE_CAMPAIGN', '/portal/youtube')
    `
    ).run(
      crypto.randomUUID(),
      campaign.user_id,
      `Campaign Approved & Active (${campaign.reference_code})`,
      `Your ${campaign.reward_ram_gb}GB Server campaign is now Active! Reach ${campaign.required_views.toLocaleString()} verified views within ${campaign.deadline_days} days.`
    );
  });

  writeAuditLog({
    actorUserId: req.authUser.id,
    actorEmail: req.authUser.email,
    action: 'YOUTUBE_CAMPAIGN_APPROVED',
    entityType: 'youtube_campaign',
    entityId: campaign.id,
    details: { referenceCode: campaign.reference_code, startedIso, expiresIso },
    ipAddress: getClientIp(req),
  });

  res.json({ message: `Campaign ${campaign.reference_code} approved and activated.`, startedAt: startedIso, expiresAt: expiresIso });
});

router.patch('/campaigns/:id/reject', (req: AuthedRequest, res) => {
  if (!req.authUser) return;
  const adminNote = String(req.body?.adminNote || '').trim().slice(0, 1500);
  if (adminNote.length < 3) {
    res.status(400).json({ error: 'Please provide a rejection reason for the creator.' });
    return;
  }

  const db = getDb();
  const campaign = db
    .prepare('SELECT * FROM youtube_campaigns WHERE id = ?')
    .get(req.params.id) as { id: string; user_id: string; reference_code: string; status: string } | undefined;

  if (!campaign) {
    res.status(404).json({ error: 'Campaign not found.' });
    return;
  }

  withTransaction(() => {
    db.prepare(
      `
      UPDATE youtube_campaigns SET
        status = 'Rejected',
        reviewed_by_user_id = ?,
        admin_note = ?,
        updated_at = datetime('now')
      WHERE id = ?
    `
    ).run(req.authUser!.id, adminNote, campaign.id);

    db.prepare(
      `
      INSERT INTO youtube_campaign_progress (id, campaign_id, actor_user_id, event_type, note)
      VALUES (?, ?, ?, 'CAMPAIGN_REJECTED', ?)
    `
    ).run(crypto.randomUUID(), campaign.id, req.authUser!.id, adminNote);

    db.prepare(
      `
      INSERT INTO notifications (id, user_id, title, body, category, link_path)
      VALUES (?, ?, ?, ?, 'YOUTUBE_CAMPAIGN', '/portal/youtube')
    `
    ).run(
      crypto.randomUUID(),
      campaign.user_id,
      `Campaign Rejected (${campaign.reference_code})`,
      adminNote
    );
  });

  writeAuditLog({
    actorUserId: req.authUser.id,
    actorEmail: req.authUser.email,
    action: 'YOUTUBE_CAMPAIGN_REJECTED',
    entityType: 'youtube_campaign',
    entityId: campaign.id,
    details: { referenceCode: campaign.reference_code },
    ipAddress: getClientIp(req),
  });

  res.json({ message: `Campaign ${campaign.reference_code} rejected.` });
});

router.patch('/campaigns/:id/suspend', (req: AuthedRequest, res) => {
  if (!req.authUser) return;
  const suspend = req.body?.suspend !== false;
  const reason = String(req.body?.reason || '').trim().slice(0, 1500);

  if (suspend && reason.length < 3) {
    res.status(400).json({ error: 'Please provide a suspension reason.' });
    return;
  }

  const db = getDb();
  const campaign = db
    .prepare('SELECT * FROM youtube_campaigns WHERE id = ?')
    .get(req.params.id) as
    | { id: string; user_id: string; reference_code: string; status: string; expires_at: string | null }
    | undefined;

  if (!campaign) {
    res.status(404).json({ error: 'Campaign not found.' });
    return;
  }

  const nextStatus = suspend
    ? 'Suspended'
    : campaign.expires_at && new Date(campaign.expires_at).getTime() <= Date.now()
      ? 'Expired'
      : 'Active';

  withTransaction(() => {
    db.prepare(
      `
      UPDATE youtube_campaigns SET
        status = ?,
        suspension_reason = ?,
        reviewed_by_user_id = ?,
        updated_at = datetime('now')
      WHERE id = ?
    `
    ).run(nextStatus, suspend ? reason : null, req.authUser!.id, campaign.id);

    db.prepare(
      `
      INSERT INTO youtube_campaign_progress (id, campaign_id, actor_user_id, event_type, note)
      VALUES (?, ?, ?, ?, ?)
    `
    ).run(
      crypto.randomUUID(),
      campaign.id,
      req.authUser!.id,
      suspend ? 'CAMPAIGN_SUSPENDED' : 'CAMPAIGN_REACTIVATED',
      suspend ? reason : reason || 'Campaign suspension lifted by administrator.'
    );

    db.prepare(
      `
      INSERT INTO notifications (id, user_id, title, body, category, link_path)
      VALUES (?, ?, ?, ?, 'YOUTUBE_CAMPAIGN', '/portal/youtube')
    `
    ).run(
      crypto.randomUUID(),
      campaign.user_id,
      suspend
        ? `Campaign Suspended (${campaign.reference_code})`
        : `Campaign Reactivated (${campaign.reference_code})`,
      suspend ? reason : 'Your campaign suspension has been lifted.'
    );
  });

  writeAuditLog({
    actorUserId: req.authUser.id,
    actorEmail: req.authUser.email,
    action: suspend ? 'YOUTUBE_CAMPAIGN_SUSPENDED' : 'YOUTUBE_CAMPAIGN_REACTIVATED',
    entityType: 'youtube_campaign',
    entityId: campaign.id,
    details: { referenceCode: campaign.reference_code, nextStatus },
    ipAddress: getClientIp(req),
  });

  res.json({ message: suspend ? 'Campaign suspended.' : `Campaign restored to ${nextStatus}.` });
});

router.post('/campaigns/:id/verify-views', (req: AuthedRequest, res) => {
  if (!req.authUser) return;
  syncExpiredYoutubeCampaigns();

  const schema = z.object({
    decision: z.enum(['verify', 'reject']).default('verify'),
    verifiedViews: z.number().int().min(0).max(50_000_000).optional(),
    verificationId: z.string().uuid().optional().nullable(),
    adminNote: z.string().trim().max(1500).optional().default(''),
  });

  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid verification payload.' });
    return;
  }

  const d = parsed.data;
  const db = getDb();
  const campaign = db
    .prepare('SELECT * FROM youtube_campaigns WHERE id = ?')
    .get(req.params.id) as
    | {
        id: string;
        user_id: string;
        reference_code: string;
        status: string;
        required_views: number;
        verified_views: number;
        reward_ram_gb: number;
        expires_at: string | null;
      }
    | undefined;

  if (!campaign) {
    res.status(404).json({ error: 'Campaign not found.' });
    return;
  }

  if (d.decision === 'reject') {
    const targetVerificationId = d.verificationId;
    if (!targetVerificationId) {
      res.status(400).json({ error: 'Verification submission ID is required to reject a proof.' });
      return;
    }
    withTransaction(() => {
      db.prepare(
        `
        UPDATE youtube_view_verifications SET
          status = 'Rejected', verified_by_user_id = ?, admin_note = ?, verified_at = datetime('now')
        WHERE id = ? AND campaign_id = ?
      `
      ).run(
        req.authUser!.id,
        d.adminNote || 'Submitted view proof could not be verified.',
        targetVerificationId,
        campaign.id
      );

      db.prepare(
        `
        INSERT INTO youtube_campaign_progress (id, campaign_id, actor_user_id, event_type, verified_views, note)
        VALUES (?, ?, ?, 'VERIFICATION_REJECTED', ?, ?)
      `
      ).run(
        crypto.randomUUID(),
        campaign.id,
        req.authUser!.id,
        campaign.verified_views,
        d.adminNote || 'View proof submission rejected.'
      );

      db.prepare(
        `
        INSERT INTO notifications (id, user_id, title, body, category, link_path)
        VALUES (?, ?, ?, ?, 'YOUTUBE_VERIFICATION', '/portal/youtube')
      `
      ).run(
        crypto.randomUUID(),
        campaign.user_id,
        `View Proof Rejected (${campaign.reference_code})`,
        d.adminNote || 'Please upload a clearer analytics screenshot showing current legitimate views.'
      );
    });

    writeAuditLog({
      actorUserId: req.authUser.id,
      actorEmail: req.authUser.email,
      action: 'YOUTUBE_VERIFICATION_REJECTED',
      entityType: 'youtube_campaign',
      entityId: campaign.id,
      details: { verificationId: d.verificationId },
      ipAddress: getClientIp(req),
    });

    res.json({ message: 'Verification proof rejected and creator notified.' });
    return;
  }

  if (d.verifiedViews === undefined) {
    res.status(400).json({ error: 'Verified view count is required.' });
    return;
  }

  if (!['Active', 'Completed'].includes(campaign.status)) {
    res.status(400).json({
      error: `Cannot verify views while campaign status is ${campaign.status}.`,
    });
    return;
  }

  const nextVerifiedViews = d.verifiedViews;
  const withinDeadline =
    !campaign.expires_at || new Date(campaign.expires_at).getTime() > Date.now();
  const targetReached = nextVerifiedViews >= campaign.required_views && withinDeadline;
  const nextStatus = targetReached ? 'Completed' : campaign.status;

  withTransaction(() => {
    if (d.verificationId) {
      db.prepare(
        `
        UPDATE youtube_view_verifications SET
          status = 'Verified', verified_views = ?, verified_by_user_id = ?, admin_note = ?, verified_at = datetime('now')
        WHERE id = ? AND campaign_id = ?
      `
      ).run(nextVerifiedViews, req.authUser!.id, d.adminNote || null, d.verificationId, campaign.id);
    } else {
      db.prepare(
        `UPDATE youtube_view_verifications SET status = 'Verified', verified_views = ?, verified_by_user_id = ?, verified_at = datetime('now') WHERE campaign_id = ? AND status = 'Pending'`
      ).run(nextVerifiedViews, req.authUser!.id, campaign.id);
    }

    db.prepare(
      `
      UPDATE youtube_campaigns SET
        verified_views = ?,
        status = ?,
        completed_at = CASE WHEN ? = 'Completed' AND completed_at IS NULL THEN datetime('now') ELSE completed_at END,
        updated_at = datetime('now')
      WHERE id = ?
    `
    ).run(nextVerifiedViews, nextStatus, nextStatus, campaign.id);

    db.prepare(
      `
      INSERT INTO youtube_campaign_progress (id, campaign_id, actor_user_id, event_type, verified_views, note)
      VALUES (?, ?, ?, ?, ?, ?)
    `
    ).run(
      crypto.randomUUID(),
      campaign.id,
      req.authUser!.id,
      targetReached ? 'CAMPAIGN_COMPLETED' : 'VIEWS_VERIFIED',
      nextVerifiedViews,
      targetReached
        ? `Verified ${nextVerifiedViews.toLocaleString()} views! Target of ${campaign.required_views.toLocaleString()} reached within deadline. Campaign marked Completed.`
        : d.adminNote || `Administrator verified ${nextVerifiedViews.toLocaleString()} legitimate views.`
    );

    db.prepare(
      `
      INSERT INTO notifications (id, user_id, title, body, category, link_path)
      VALUES (?, ?, ?, ?, 'YOUTUBE_VERIFICATION', '/portal/youtube')
    `
    ).run(
      crypto.randomUUID(),
      campaign.user_id,
      targetReached
        ? `Target Reached! Campaign Completed (${campaign.reference_code})`
        : `Views Verified (${campaign.reference_code})`,
      targetReached
        ? `Congratulations! ${nextVerifiedViews.toLocaleString()} views verified. You can now claim your ${campaign.reward_ram_gb}GB Server reward.`
        : `Your campaign now has ${nextVerifiedViews.toLocaleString()} verified views out of ${campaign.required_views.toLocaleString()} required.`
    );
  });

  writeAuditLog({
    actorUserId: req.authUser.id,
    actorEmail: req.authUser.email,
    action: targetReached ? 'YOUTUBE_CAMPAIGN_COMPLETED' : 'YOUTUBE_VIEWS_VERIFIED',
    entityType: 'youtube_campaign',
    entityId: campaign.id,
    details: {
      referenceCode: campaign.reference_code,
      verifiedViews: nextVerifiedViews,
      targetReached,
    },
    ipAddress: getClientIp(req),
  });

  res.json({
    message: targetReached
      ? `Verified ${nextVerifiedViews.toLocaleString()} views — campaign marked Completed and ready for reward claim!`
      : `Verified views updated to ${nextVerifiedViews.toLocaleString()}.`,
    status: nextStatus,
    verifiedViews: nextVerifiedViews,
  });
});

router.patch('/claims/:claimId', (req: AuthedRequest, res) => {
  if (!req.authUser) return;
  const schema = z.object({
    action: z.enum(['approve', 'reject', 'deliver']),
    assignedServerName: z.string().trim().max(140).optional().default(''),
    assignedServerNode: z.string().trim().max(140).optional().default(''),
    assignedServerSpecs: z.string().trim().max(300).optional().default(''),
    provisioningUrl: z.string().trim().max(300).optional().default(''),
    adminNote: z.string().trim().max(1500).optional().default(''),
  });

  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid reward claim action payload.' });
    return;
  }

  const d = parsed.data;
  if (d.provisioningUrl && !isValidSafeHttpUrl(d.provisioningUrl)) {
    res.status(400).json({ error: 'Provisioning URL must begin with https:// or http://.' });
    return;
  }

  const db = getDb();
  const claim = db
    .prepare(
      `
      SELECT rc.*, yc.reference_code
      FROM youtube_reward_claims rc
      JOIN youtube_campaigns yc ON yc.id = rc.campaign_id
      WHERE rc.id = ?
    `
    )
    .get(req.params.claimId) as
    | {
        id: string;
        campaign_id: string;
        user_id: string;
        reference_code: string;
        reward_ram_gb: number;
        status: string;
      }
    | undefined;

  if (!claim) {
    res.status(404).json({ error: 'Reward claim not found.' });
    return;
  }

  if ((d.action === 'approve' || d.action === 'deliver') && !d.assignedServerName.trim()) {
    res.status(400).json({ error: 'Please assign a server identifier/name before approving or delivering.' });
    return;
  }

  if (d.action === 'reject' && d.adminNote.trim().length < 3) {
    res.status(400).json({ error: 'Please provide an administrator note explaining the rejection.' });
    return;
  }

  const nextClaimStatus =
    d.action === 'approve' ? 'Approved' : d.action === 'deliver' ? 'Delivered' : 'Rejected';
  const nextCampaignStatus =
    d.action === 'deliver' ? 'Reward Claimed' : d.action === 'approve' ? 'Reward Pending' : 'Completed';

  withTransaction(() => {
    db.prepare(
      `
      UPDATE youtube_reward_claims SET
        status = ?,
        assigned_server_name = COALESCE(NULLIF(?, ''), assigned_server_name),
        assigned_server_node = COALESCE(NULLIF(?, ''), assigned_server_node),
        assigned_server_specs = COALESCE(NULLIF(?, ''), assigned_server_specs),
        provisioning_url = COALESCE(NULLIF(?, ''), provisioning_url),
        admin_note = COALESCE(NULLIF(?, ''), admin_note),
        reviewed_by_user_id = ?,
        approved_at = CASE WHEN ? IN ('Approved', 'Delivered') AND approved_at IS NULL THEN datetime('now') ELSE approved_at END,
        delivered_at = CASE WHEN ? = 'Delivered' THEN datetime('now') ELSE delivered_at END,
        updated_at = datetime('now')
      WHERE id = ?
    `
    ).run(
      nextClaimStatus,
      d.assignedServerName,
      d.assignedServerNode,
      d.assignedServerSpecs,
      d.provisioningUrl,
      d.adminNote,
      req.authUser!.id,
      nextClaimStatus,
      nextClaimStatus,
      claim.id
    );

    db.prepare(
      `UPDATE youtube_campaigns SET status = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(nextCampaignStatus, claim.campaign_id);

    db.prepare(
      `
      INSERT INTO youtube_campaign_progress (id, campaign_id, actor_user_id, event_type, note)
      VALUES (?, ?, ?, ?, ?)
    `
    ).run(
      crypto.randomUUID(),
      claim.campaign_id,
      req.authUser!.id,
      d.action === 'deliver'
        ? 'REWARD_DELIVERED'
        : d.action === 'approve'
          ? 'REWARD_APPROVED'
          : 'REWARD_REJECTED',
      d.adminNote ||
        (d.action === 'deliver'
          ? `Server ${d.assignedServerName} (${claim.reward_ram_gb}GB) delivered.`
          : d.action === 'approve'
            ? `Reward approved and server ${d.assignedServerName} assigned.`
            : 'Reward claim rejected.')
    );

    db.prepare(
      `
      INSERT INTO notifications (id, user_id, title, body, category, link_path)
      VALUES (?, ?, ?, ?, 'YOUTUBE_REWARD', '/portal/youtube')
    `
    ).run(
      crypto.randomUUID(),
      claim.user_id,
      d.action === 'deliver'
        ? `Server Reward Delivered (${claim.reference_code})`
        : d.action === 'approve'
          ? `Server Reward Approved (${claim.reference_code})`
          : `Reward Claim Rejected (${claim.reference_code})`,
      d.action === 'deliver'
        ? `Your ${claim.reward_ram_gb}GB server (${d.assignedServerName}) has been provisioned and delivered.`
        : d.action === 'approve'
          ? `Your ${claim.reward_ram_gb}GB reward is approved and assigned to ${d.assignedServerName}. Claim it in your dashboard!`
          : d.adminNote
    );
  });

  writeAuditLog({
    actorUserId: req.authUser.id,
    actorEmail: req.authUser.email,
    action: `YOUTUBE_REWARD_${d.action.toUpperCase()}`,
    entityType: 'youtube_reward_claim',
    entityId: claim.id,
    details: {
      referenceCode: claim.reference_code,
      serverName: d.assignedServerName || undefined,
    },
    ipAddress: getClientIp(req),
  });

  res.json({
    message:
      d.action === 'deliver'
        ? 'Server reward marked as delivered!'
        : d.action === 'approve'
          ? 'Reward approved and server assigned.'
          : 'Reward claim rejected.',
  });
});

export default router;
