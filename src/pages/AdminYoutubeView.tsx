import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  Gift,
  Play,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type {
  YoutubeCampaign,
  YoutubeProgressEvent,
  YoutubeRewardClaim,
  YoutubeViewVerification,
} from '../types/portal';
import {
  getCampaignProgressStats,
  YOUTUBE_CAMPAIGN_STATUSES,
} from '../shared/youtubeProgram';
import { YoutubeCampaignStatusBadge } from '../components/YoutubeProgramViews';

interface AdminYoutubeOverviewResponse {
  metrics: {
    totalCampaigns: number;
    pendingApproval: number;
    activeCampaigns: number;
    completedCampaigns: number;
    pendingVerifications: number;
    pendingClaims: number;
    totalVerifiedViews: number;
    totalDeliveredRamGb: number;
  };
  campaigns: YoutubeCampaign[];
  tiers: Array<{ id: string; name: string; views_label: string; reward_ram_gb: number }>;
  pagination: {
    page: number;
    pageSize: number;
    totalCount: number;
    totalPages: number;
  };
}

interface AdminCampaignDetailResponse {
  campaign: YoutubeCampaign;
  verifications: YoutubeViewVerification[];
  progress: YoutubeProgressEvent[];
  claim: YoutubeRewardClaim | null;
  liveApiStats: { viewCount: number; title: string; channelTitle: string } | null;
}

export default function AdminYoutubeView() {
  const { apiFetch } = useApp();
  const [overview, setOverview] = useState<AdminYoutubeOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);

  // Filters, sorting, pagination
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [tierFilter, setTierFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState('newest');
  const [page, setPage] = useState(1);

  // Selected campaign inspection
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<AdminCampaignDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Action states
  const [adminNote, setAdminNote] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [suspendReason, setSuspendReason] = useState('');
  const [verifiedViewsInput, setVerifiedViewsInput] = useState('');
  const [verifyNoteInput, setVerifyNoteInput] = useState('');
  const [activeVerificationId, setActiveVerificationId] = useState<string | null>(null);

  // Reward claim states
  const [serverName, setServerName] = useState('');
  const [serverNode, setServerNode] = useState('');
  const [serverSpecs, setServerSpecs] = useState('');
  const [provisioningUrl, setProvisioningUrl] = useState('');
  const [claimNote, setClaimNote] = useState('');

  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('q', search.trim());
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      if (tierFilter !== 'ALL') params.set('tierId', tierFilter);
      params.set('sortBy', sortBy);
      params.set('page', String(page));
      params.set('pageSize', '8');

      const res = await apiFetch<AdminYoutubeOverviewResponse>(
        `/api/admin/youtube/overview?${params.toString()}`
      );
      setOverview(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load YouTube campaigns.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, search, statusFilter, tierFilter, sortBy, page]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const loadDetail = useCallback(
    async (id: string) => {
      setSelectedId(id);
      setDetailLoading(true);
      setErrorMsg('');
      try {
        const res = await apiFetch<AdminCampaignDetailResponse>(
          `/api/admin/youtube/campaigns/${id}`
        );
        setDetail(res);
        const pendingVer = res.verifications.find((v) => v.status === 'Pending');
        setActiveVerificationId(pendingVer ? pendingVer.id : null);
        setVerifiedViewsInput(
          String(
            res.liveApiStats?.viewCount ??
              pendingVer?.submitted_views ??
              res.campaign.reported_views ??
              res.campaign.verified_views ??
              0
          )
        );
        setAdminNote(res.campaign.admin_note || '');
        setRejectReason('');
        setSuspendReason(res.campaign.suspension_reason || '');
        setVerifyNoteInput('');
        setServerName(res.claim?.assigned_server_name || '');
        setServerNode(res.claim?.assigned_server_node || 'US-EAST-01');
        setServerSpecs(
          res.claim?.assigned_server_specs ||
            `${res.campaign.reward_ram_gb}GB DDR4 RAM · NVMe Storage · Unmetered Bandwidth`
        );
        setProvisioningUrl(res.claim?.provisioning_url || '');
        setClaimNote(res.claim?.admin_note || '');
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to load campaign details.');
      } finally {
        setDetailLoading(false);
      }
    },
    [apiFetch]
  );

  const runAction = async (fn: () => Promise<void>) => {
    setErrorMsg('');
    setFeedback('');
    try {
      await fn();
      await loadOverview();
      if (selectedId) await loadDetail(selectedId);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Action failed.');
    }
  };

  const handleApprove = () =>
    runAction(async () => {
      if (!selectedId) return;
      const res = await apiFetch<{ message: string }>(
        `/api/admin/youtube/campaigns/${selectedId}/approve`,
        {
          method: 'PATCH',
          body: JSON.stringify({ adminNote }),
        }
      );
      setFeedback(res.message);
    });

  const handleReject = () =>
    runAction(async () => {
      if (!selectedId) return;
      const res = await apiFetch<{ message: string }>(
        `/api/admin/youtube/campaigns/${selectedId}/reject`,
        {
          method: 'PATCH',
          body: JSON.stringify({ adminNote: rejectReason }),
        }
      );
      setFeedback(res.message);
    });

  const handleToggleSuspend = (suspend: boolean) =>
    runAction(async () => {
      if (!selectedId) return;
      const res = await apiFetch<{ message: string }>(
        `/api/admin/youtube/campaigns/${selectedId}/suspend`,
        {
          method: 'PATCH',
          body: JSON.stringify({ suspend, reason: suspendReason }),
        }
      );
      setFeedback(res.message);
    });

  const handleVerifyViews = (decision: 'verify' | 'reject', targetVerificationId?: string | null) =>
    runAction(async () => {
      if (!selectedId) return;
      const viewsNum = Number.parseInt(verifiedViewsInput, 10);
      const res = await apiFetch<{ message: string }>(
        `/api/admin/youtube/campaigns/${selectedId}/verify-views`,
        {
          method: 'POST',
          body: JSON.stringify({
            decision,
            verifiedViews: decision === 'verify' ? viewsNum : undefined,
            verificationId: targetVerificationId ?? activeVerificationId,
            adminNote: verifyNoteInput,
          }),
        }
      );
      setFeedback(res.message);
    });

  const handleClaimAction = (action: 'approve' | 'reject' | 'deliver') =>
    runAction(async () => {
      if (!detail?.claim) return;
      const res = await apiFetch<{ message: string }>(
        `/api/admin/youtube/claims/${detail.claim.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            action,
            assignedServerName: serverName,
            assignedServerNode: serverNode,
            assignedServerSpecs: serverSpecs,
            provisioningUrl,
            adminNote: claimNote,
          }),
        }
      );
      setFeedback(res.message);
    });

  const m = overview?.metrics;

  return (
    <div className="space-y-6">
      {/* KPI Overview */}
      {m && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[
            ['Total Campaigns', m.totalCampaigns.toLocaleString()],
            ['Pending Approval', m.pendingApproval.toLocaleString()],
            ['Active Campaigns', m.activeCampaigns.toLocaleString()],
            ['Pending View Proofs', m.pendingVerifications.toLocaleString()],
            ['Completed Campaigns', m.completedCampaigns.toLocaleString()],
            ['Pending Reward Claims', m.pendingClaims.toLocaleString()],
            ['Verified Views Total', m.totalVerifiedViews.toLocaleString()],
            ['Delivered Server RAM', `${m.totalDeliveredRamGb} GB`],
          ].map(([label, val]) => (
            <div key={String(label)} className="rounded-2xl border border-[#E6E8E6] bg-white p-4">
              <p className="text-xs text-[#5A605C]">{label}</p>
              <p className="mt-1.5 font-mono text-2xl font-bold text-[#111312] tabular-nums">
                {val}
              </p>
            </div>
          ))}
        </div>
      )}

      {/* Search, Filters, Sorting */}
      <div className="rounded-2xl border border-[#E6E8E6] bg-white p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative min-w-[220px] flex-1 max-w-xs">
            <Search className="w-3.5 h-3.5 text-[#767D78] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              placeholder="Search ref code, creator, or URL..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              className="w-full pl-8 pr-3 py-2 rounded-xl border border-[#D4D8D5] text-xs"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 rounded-xl border border-[#D4D8D5] text-xs bg-white"
          >
            <option value="ALL">All Statuses</option>
            {YOUTUBE_CAMPAIGN_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            value={tierFilter}
            onChange={(e) => {
              setTierFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 rounded-xl border border-[#D4D8D5] text-xs bg-white"
          >
            <option value="ALL">All Reward Tiers</option>
            {(overview?.tiers || []).map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.views_label})
              </option>
            ))}
          </select>

          <select
            value={sortBy}
            onChange={(e) => {
              setSortBy(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 rounded-xl border border-[#D4D8D5] text-xs bg-white"
          >
            <option value="newest">Sort: Newest First</option>
            <option value="deadline">Sort: Deadline Soonest</option>
            <option value="ram_desc">Sort: Highest Server RAM</option>
            <option value="views_desc">Sort: Most Verified Views</option>
            <option value="oldest">Sort: Oldest First</option>
          </select>
        </div>
      </div>

      {feedback && (
        <div className="p-3.5 rounded-xl bg-[#E9FAD6] border border-[#C5E8A1] text-[#1D5610] text-xs font-medium flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{feedback}</span>
          </span>
          <button type="button" onClick={() => setFeedback('')} className="underline">
            Dismiss
          </button>
        </div>
      )}
      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Split List + Inspection Console */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left List + Pagination */}
        <div className="lg:col-span-5 rounded-2xl border border-[#E6E8E6] bg-white overflow-hidden">
          <div className="px-4 py-3.5 border-b border-[#ECEEEC] flex items-center justify-between">
            <h2 className="font-bold text-sm text-[#111312]">
              YouTube Promotion Campaigns ({overview?.pagination.totalCount ?? 0})
            </h2>
            <span className="font-mono text-xs text-[#767D78]">
              Page {overview?.pagination.page ?? 1}/{overview?.pagination.totalPages ?? 1}
            </span>
          </div>

          {loading ? (
            <div className="p-6 text-xs text-[#5A605C]">Loading campaigns...</div>
          ) : !overview || overview.campaigns.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#5A605C]">
              No campaigns match the selected filters.
            </div>
          ) : (
            <div className="divide-y divide-[#ECEEEC]">
              {overview.campaigns.map((c) => {
                const stats = getCampaignProgressStats({
                  verifiedViews: c.verified_views,
                  requiredViews: c.required_views,
                  deadlineDays: c.deadline_days,
                  expiresAt: c.expires_at,
                  status: c.status,
                });
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => loadDetail(c.id)}
                    className={`w-full text-left p-4 hover:bg-[#FAFBF9] transition-colors space-y-2 ${
                      selectedId === c.id ? 'bg-[#F4F9EE]' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-[#2B7A19]">
                        {c.reference_code}
                      </span>
                      <YoutubeCampaignStatusBadge status={c.status} dark={false} />
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-[#111312] truncate">{c.creator_name}</span>
                      <span className="font-mono font-bold text-[#111312] shrink-0">
                        {c.reward_ram_gb}GB RAM
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[#5A605C] font-mono tabular-nums">
                      <span>
                        {c.verified_views.toLocaleString()} / {c.required_views.toLocaleString()} views ({stats.progressPercent}%)
                      </span>
                      <span>
                        {c.status === 'Pending Approval'
                          ? `${c.deadline_days}d window`
                          : `${stats.remainingDays}d left`}
                      </span>
                    </div>
                    {(Number(c.pending_verifications_count || 0) > 0 ||
                      c.claim_status === 'Pending') && (
                      <div className="flex flex-wrap gap-2 text-[11px] font-semibold">
                        {Number(c.pending_verifications_count || 0) > 0 && (
                          <span className="text-amber-700">
                            {c.pending_verifications_count} proof awaiting verification
                          </span>
                        )}
                        {c.claim_status === 'Pending' && (
                          <span className="text-sky-700">Reward claim pending</span>
                        )}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* Pagination */}
          {overview && overview.pagination.totalPages > 1 && (
            <div className="px-4 py-3 border-t border-[#ECEEEC] flex items-center justify-between text-xs">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#D4D8D5] disabled:opacity-40"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Previous</span>
              </button>
              <span className="font-mono text-[#5A605C]">
                {overview.pagination.page} / {overview.pagination.totalPages}
              </span>
              <button
                type="button"
                disabled={page >= overview.pagination.totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#D4D8D5] disabled:opacity-40"
              >
                <span>Next</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Right Detail & Actions Panel */}
        <div className="lg:col-span-7">
          {!selectedId ? (
            <div className="rounded-2xl border border-[#E6E8E6] bg-white p-10 text-center text-sm text-[#5A605C]">
              Select a YouTube promotion campaign from the list to approve applications, verify video views, monitor deadlines, suspend suspicious campaigns, or provision server rewards.
            </div>
          ) : detailLoading || !detail ? (
            <div className="rounded-2xl border border-[#E6E8E6] bg-white p-8 text-sm text-[#5A605C]">
              Loading campaign inspection data...
            </div>
          ) : (
            <div className="space-y-5">
              {/* Campaign Header & Links */}
              <div className="rounded-2xl border border-[#E6E8E6] bg-white p-6 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#ECEEEC] pb-4">
                  <div>
                    <p className="font-mono text-xs font-semibold text-[#2B7A19]">
                      {detail.campaign.reference_code} · {detail.campaign.tier_name}
                    </p>
                    <h3 className="text-xl font-bold text-[#111312] mt-0.5">
                      {detail.campaign.creator_name} ({detail.campaign.creator_email})
                    </h3>
                    {detail.campaign.organization_name && (
                      <p className="text-xs text-[#5A605C]">
                        Organization: {detail.campaign.organization_name}
                      </p>
                    )}
                  </div>
                  <YoutubeCampaignStatusBadge status={detail.campaign.status} dark={false} />
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-[#FAFBF9] p-4 rounded-xl border border-[#ECEEEC]">
                  <div>
                    <span className="text-[#767D78] block">Verified / Target</span>
                    <strong className="font-mono text-sm tabular-nums text-[#111312]">
                      {detail.campaign.verified_views.toLocaleString()} /{' '}
                      {detail.campaign.required_views.toLocaleString()}
                    </strong>
                  </div>
                  <div>
                    <span className="text-[#767D78] block">Creator Reported</span>
                    <strong className="font-mono text-sm tabular-nums text-[#111312]">
                      {detail.campaign.reported_views.toLocaleString()}
                    </strong>
                  </div>
                  <div>
                    <span className="text-[#767D78] block">Reward RAM</span>
                    <strong className="font-mono text-sm tabular-nums text-[#2B7A19]">
                      {detail.campaign.reward_ram_gb}GB Server
                    </strong>
                  </div>
                  <div>
                    <span className="text-[#767D78] block">Deadline</span>
                    <strong className="font-mono text-sm tabular-nums text-[#111312]">
                      {detail.campaign.deadline_days} Days
                    </strong>
                  </div>
                </div>

                <div className="text-xs space-y-2">
                  <p className="text-[#373C39] leading-relaxed">
                    <strong>Description:</strong> {detail.campaign.promotion_description}
                  </p>
                  <div className="flex flex-wrap gap-4 pt-1">
                    <a
                      href={detail.campaign.youtube_video_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 font-semibold text-[#2B7A19] underline"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>Open Submitted YouTube Video</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    <a
                      href={detail.campaign.youtube_channel_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 font-semibold text-[#111312] underline"
                    >
                      <span>Open Creator Channel</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                  {detail.campaign.started_at && detail.campaign.expires_at && (
                    <p className="font-mono text-[11px] text-[#5A605C]">
                      Activated: {detail.campaign.started_at} · Expires: {detail.campaign.expires_at}
                    </p>
                  )}
                  {detail.liveApiStats && (
                    <div className="p-2.5 rounded-lg bg-[#E9FAD6] text-[#1D5610] text-xs font-mono">
                      YouTube API Live Public Count: {detail.liveApiStats.viewCount.toLocaleString()} views ({detail.liveApiStats.title})
                    </div>
                  )}
                </div>

                {/* Application Approval / Rejection / Suspension Controls */}
                {detail.campaign.status === 'Pending Approval' && (
                  <div className="pt-4 border-t border-[#ECEEEC] space-y-3">
                    <p className="text-xs font-bold uppercase tracking-wider text-[#5A605C]">
                      Application Decision
                    </p>
                    <input
                      placeholder="Optional approval note for creator..."
                      value={adminNote}
                      onChange={(e) => setAdminNote(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-[#D4D8D5] text-xs"
                    />
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={handleApprove}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#9EE855] text-[#0D0F0E] text-xs font-semibold hover:bg-[#8FDD42]"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>Approve & Start {detail.campaign.deadline_days}-Day Clock</span>
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-2 pt-2">
                      <input
                        placeholder="Rejection reason (required to reject)..."
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-[#D4D8D5] text-xs"
                      />
                      <button
                        type="button"
                        onClick={handleReject}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-red-300 text-red-700 text-xs font-semibold hover:bg-red-50"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Reject Application</span>
                      </button>
                    </div>
                  </div>
                )}

                {['Active', 'Completed', 'Suspended'].includes(detail.campaign.status) && (
                  <div className="pt-4 border-t border-[#ECEEEC] space-y-2">
                    <p className="text-xs font-bold uppercase tracking-wider text-[#5A605C]">
                      Moderation & Anti-Fraud Control
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <input
                        placeholder="Suspension reason or reinstatement note..."
                        value={suspendReason}
                        onChange={(e) => setSuspendReason(e.target.value)}
                        className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-[#D4D8D5] text-xs"
                      />
                      {detail.campaign.status === 'Suspended' ? (
                        <button
                          type="button"
                          onClick={() => handleToggleSuspend(false)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#0D0F0E] text-white text-xs font-semibold"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>Lift Suspension</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleToggleSuspend(true)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-red-300 text-red-700 text-xs font-semibold hover:bg-red-50"
                        >
                          <ShieldAlert className="w-3.5 h-3.5" />
                          <span>Suspend Suspicious Campaign</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* View Count Verification Console */}
              {['Active', 'Completed'].includes(detail.campaign.status) && (
                <div className="rounded-2xl border border-[#E6E8E6] bg-white p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <h4 className="font-bold text-sm text-[#111312]">
                      Verify &amp; Update Legitimate Views
                    </h4>
                    <span className="text-xs font-mono text-[#5A605C]">
                      Target: {detail.campaign.required_views.toLocaleString()}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold mb-1">
                        Verified Legitimate Views
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={verifiedViewsInput}
                        onChange={(e) => setVerifiedViewsInput(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-[#D4D8D5] text-xs font-mono tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold mb-1">
                        Verification Note (Optional)
                      </label>
                      <input
                        placeholder="e.g. Checked public analytics & engagement..."
                        value={verifyNoteInput}
                        onChange={(e) => setVerifyNoteInput(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-[#D4D8D5] text-xs"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => handleVerifyViews('verify')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#0D0F0E] text-white text-xs font-semibold hover:bg-[#222624]"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Verify &amp; Save View Count</span>
                    </button>
                    {activeVerificationId && (
                      <button
                        type="button"
                        onClick={() => handleVerifyViews('reject', activeVerificationId)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-red-300 text-red-700 text-xs font-semibold hover:bg-red-50"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Reject Selected Proof</span>
                      </button>
                    )}
                  </div>

                  {detail.verifications.length > 0 && (
                    <div className="pt-3 border-t border-[#ECEEEC] space-y-2">
                      <p className="text-xs font-bold text-[#5A605C]">
                        Creator Proof Submissions ({detail.verifications.length})
                      </p>
                      <div className="space-y-2 max-h-56 overflow-y-auto">
                        {detail.verifications.map((v) => (
                          <div
                            key={v.id}
                            className={`p-3 rounded-xl border text-xs space-y-1 ${
                              activeVerificationId === v.id
                                ? 'border-[#2B7A19] bg-[#F4F9EE]'
                                : 'border-[#ECEEEC] bg-[#FAFBF9]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono font-semibold tabular-nums">
                                Reported: {v.submitted_views.toLocaleString()} views
                                {v.request_completion ? ' · Completion Requested' : ''}
                              </span>
                              <span className="font-semibold">{v.status}</span>
                            </div>
                            {v.creator_note && <p className="text-[#5A605C]">{v.creator_note}</p>}
                            <div className="flex flex-wrap items-center gap-3 pt-1">
                              {v.proof_url && (
                                <a
                                  href={v.proof_url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[#2B7A19] underline"
                                >
                                  Analytics Link
                                </a>
                              )}
                              {v.proof_document_id && (
                                <a
                                  href={`/api/documents/${v.proof_document_id}/download`}
                                  className="inline-flex items-center gap-1 text-[#111312] underline"
                                >
                                  <Download className="w-3 h-3" />
                                  <span>{v.proof_filename || 'Download Screenshot'}</span>
                                </a>
                              )}
                              {v.status === 'Pending' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActiveVerificationId(v.id);
                                    setVerifiedViewsInput(String(v.submitted_views));
                                  }}
                                  className="text-[#2B7A19] font-semibold underline"
                                >
                                  Select for Review
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Reward Claim & Server Provisioning Workflow */}
              {detail.claim && (
                <div className="rounded-2xl border border-[#E6E8E6] bg-white p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Gift className="w-4 h-4 text-[#2B7A19]" />
                      <h4 className="font-bold text-sm text-[#111312]">
                        Server Reward Claim &amp; Delivery ({detail.claim.reward_ram_gb}GB RAM)
                      </h4>
                    </div>
                    <span className="font-mono text-xs font-semibold text-[#2B7A19]">
                      Claim Status: {detail.claim.status}
                    </span>
                  </div>

                  <div className="rounded-xl bg-[#FAFBF9] border border-[#ECEEEC] p-3 text-xs space-y-1">
                    <p>
                      <strong>Preferred Region:</strong>{' '}
                      {detail.claim.preferred_region || 'Not specified'}
                    </p>
                    <p>
                      <strong>Server Purpose:</strong>{' '}
                      {detail.claim.server_purpose || 'Not specified'}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <label className="block font-semibold mb-1">Assigned Server Name / ID</label>
                      <input
                        placeholder="e.g. HX-YT-NODE-48G-01"
                        value={serverName}
                        onChange={(e) => setServerName(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-[#D4D8D5]"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Server Node / Region</label>
                      <input
                        placeholder="e.g. US-EAST-01 (Virginia)"
                        value={serverNode}
                        onChange={(e) => setServerNode(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-[#D4D8D5]"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Assigned Specifications</label>
                      <input
                        value={serverSpecs}
                        onChange={(e) => setServerSpecs(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-[#D4D8D5]"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Provisioning / Panel URL</label>
                      <input
                        placeholder="https://panel.helzerx.cyou/server/..."
                        value={provisioningUrl}
                        onChange={(e) => setProvisioningUrl(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-[#D4D8D5]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold mb-1">
                      Administrator Reward Note
                    </label>
                    <input
                      placeholder="Credentials delivery instructions or rejection explanation..."
                      value={claimNote}
                      onChange={(e) => setClaimNote(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-[#D4D8D5] text-xs"
                    />
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => handleClaimAction('approve')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#0D0F0E] text-white text-xs font-semibold hover:bg-[#222624]"
                    >
                      <Server className="w-3.5 h-3.5" />
                      <span>Approve Reward &amp; Assign Server</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleClaimAction('deliver')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#9EE855] text-[#0D0F0E] text-xs font-semibold hover:bg-[#8FDD42]"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Mark Reward as Delivered</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleClaimAction('reject')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-red-300 text-red-700 text-xs font-semibold hover:bg-red-50"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Reject Reward</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Progress & Audit Timeline */}
              <div className="rounded-2xl border border-[#E6E8E6] bg-white p-6 space-y-3">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-[#2B7A19]" />
                  <h4 className="font-bold text-sm text-[#111312]">
                    Campaign Activity &amp; Audit Timeline
                  </h4>
                </div>
                <div className="divide-y divide-[#ECEEEC] max-h-56 overflow-y-auto">
                  {detail.progress.map((p) => (
                    <div key={p.id} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                      <div>
                        <span className="font-mono font-semibold text-[#2B7A19] mr-2">
                          {p.event_type}
                        </span>
                        <span className="text-[#111312]">{p.note}</span>
                      </div>
                      <span className="font-mono text-[#767D78] whitespace-nowrap">
                        {p.created_at}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
