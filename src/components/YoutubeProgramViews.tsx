import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  Award,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  FileUp,
  Gift,
  Play,
  Plus,
  Server,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Upload,
  X,
  XCircle,
  Youtube,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useApp } from '../context/AppContext';
import type {
  YoutubeCampaign,
  YoutubeDashboardData,
  YoutubeRewardTier,
} from '../types/portal';
import {
  calculateCampaignDeadlineDays,
  DEADLINE_MILESTONES,
  getCampaignProgressStats,
  isValidSafeHttpUrl,
  isValidYouTubeChannelUrl,
  parseYouTubeVideoId,
  YOUTUBE_CAMPAIGN_STATUSES,
  YOUTUBE_REWARD_TIERS,
} from '../shared/youtubeProgram';

interface ProgramBootstrapResponse {
  tiers: YoutubeRewardTier[];
  milestones: Array<{ views: number; days: number }>;
  youtubeApiConfigured: boolean;
}

function addDaysFormatted(base: Date, days: number): string {
  const copy = new Date(base.getTime() + days * 24 * 60 * 60 * 1000);
  return copy.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function YoutubeCampaignStatusBadge({
  status,
  dark = true,
}: {
  status: string;
  dark?: boolean;
}) {
  let style = dark
    ? 'bg-white/10 text-[#C4C9C6] border-white/15'
    : 'bg-[#F4F6F4] text-[#4A504C] border-[#E2E5E2]';
  let Icon = Clock;

  switch (status) {
    case 'Pending Approval':
      style = dark
        ? 'bg-amber-500/15 text-amber-300 border-amber-400/30'
        : 'bg-amber-50 text-amber-800 border-amber-200';
      Icon = Clock;
      break;
    case 'Active':
      style = dark
        ? 'bg-[#9EE855]/15 text-[#9EE855] border-[#9EE855]/35'
        : 'bg-[#E9FAD6] text-[#2B7A19] border-[#C5E8A1]';
      Icon = Play;
      break;
    case 'Completed':
      style = dark
        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/35'
        : 'bg-emerald-50 text-emerald-800 border-emerald-200';
      Icon = CheckCircle2;
      break;
    case 'Reward Pending':
      style = dark
        ? 'bg-sky-500/15 text-sky-300 border-sky-400/35'
        : 'bg-sky-50 text-sky-800 border-sky-200';
      Icon = Gift;
      break;
    case 'Reward Claimed':
      style = dark
        ? 'bg-[#9EE855]/25 text-[#D8FFAA] border-[#9EE855]/50'
        : 'bg-[#0D0F0E] text-[#9EE855] border-[#0D0F0E]';
      Icon = Award;
      break;
    case 'Expired':
      style = dark
        ? 'bg-zinc-500/20 text-zinc-300 border-zinc-400/30'
        : 'bg-zinc-100 text-zinc-700 border-zinc-300';
      Icon = AlertCircle;
      break;
    case 'Rejected':
    case 'Suspended':
      style = dark
        ? 'bg-red-500/15 text-red-300 border-red-400/35'
        : 'bg-red-50 text-red-700 border-red-200';
      Icon = status === 'Suspended' ? ShieldAlert : XCircle;
      break;
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold whitespace-nowrap shrink-0 ${style}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" />
      <span>{status}</span>
    </span>
  );
}

function getTierFromApiOrFallback(tiers: YoutubeRewardTier[]): YoutubeRewardTier[] {
  if (tiers.length > 0) return tiers;
  return YOUTUBE_REWARD_TIERS.map((t) => ({
    id: t.id,
    slug: t.slug,
    name: t.name,
    views_label: t.viewsLabel,
    min_views: t.minViews,
    max_views: t.maxViews,
    reward_ram_gb: t.rewardRamGb,
    min_deadline_days: t.minDeadlineDays,
    max_deadline_days: t.maxDeadlineDays,
    badge_label: t.badgeLabel,
    is_flagship: t.isFlagship ? 1 : 0,
    sort_order: t.sortOrder,
  }));
}

export function YoutubeApplicationModal({
  isOpen,
  onClose,
  tiers,
  initialTierId,
  initialTargetViews,
  onSuccess,
}: {
  isOpen: boolean;
  onClose: () => void;
  tiers: YoutubeRewardTier[];
  initialTierId?: string;
  initialTargetViews?: number;
  onSuccess: (result: { referenceCode: string; message: string }) => Promise<void> | void;
}) {
  const { user, apiFetch } = useApp();
  const normalizedTiers = useMemo(() => getTierFromApiOrFallback(tiers), [tiers]);

  const [tierId, setTierId] = useState(initialTierId || normalizedTiers[0]?.id || 'yt-tier-8gb');
  const selectedTier = useMemo(
    () => normalizedTiers.find((t) => t.id === tierId) || normalizedTiers[0],
    [normalizedTiers, tierId]
  );

  const [requiredViews, setRequiredViews] = useState<number>(
    initialTargetViews || selectedTier?.max_views || 1000
  );
  const [youtubeVideoUrl, setYoutubeVideoUrl] = useState('');
  const [youtubeChannelUrl, setYoutubeChannelUrl] = useState('');
  const [promotionDescription, setPromotionDescription] = useState('');
  const [step, setStep] = useState<'form' | 'review'>('form');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    const nextTier =
      normalizedTiers.find((t) => t.id === (initialTierId || normalizedTiers[0]?.id)) ||
      normalizedTiers[0];
    if (nextTier) {
      setTierId(nextTier.id);
      const boundedTarget =
        initialTargetViews &&
        initialTargetViews >= nextTier.min_views &&
        initialTargetViews <= nextTier.max_views
          ? initialTargetViews
          : nextTier.max_views;
      setRequiredViews(boundedTarget);
    }
    setStep('form');
    setErrorMsg('');
  }, [isOpen, initialTierId, initialTargetViews, normalizedTiers]);

  if (!isOpen || !selectedTier) return null;

  const calculatedDeadlineDays = calculateCampaignDeadlineDays(requiredViews);
  const previewStartDate = new Date();
  const previewStartLabel = previewStartDate.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const previewEndLabel = addDaysFormatted(previewStartDate, calculatedDeadlineDays);
  const parsedVideoId = youtubeVideoUrl ? parseYouTubeVideoId(youtubeVideoUrl) : null;

  const handleTierChange = (nextId: string) => {
    setTierId(nextId);
    const tier = normalizedTiers.find((t) => t.id === nextId);
    if (tier) {
      setRequiredViews(tier.max_views);
    }
  };

  const handleReview = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!parseYouTubeVideoId(youtubeVideoUrl)) {
      setErrorMsg(
        'Please enter a valid YouTube video URL (youtube.com/watch?v=..., youtu.be/..., or youtube.com/shorts/...).'
      );
      return;
    }
    if (!isValidYouTubeChannelUrl(youtubeChannelUrl)) {
      setErrorMsg(
        'Please enter a valid YouTube channel URL (e.g. https://www.youtube.com/@yourchannel).'
      );
      return;
    }
    if (requiredViews < selectedTier.min_views || requiredViews > selectedTier.max_views) {
      setErrorMsg(
        `View target must be between ${selectedTier.min_views.toLocaleString()} and ${selectedTier.max_views.toLocaleString()} for ${selectedTier.name}.`
      );
      return;
    }
    if (promotionDescription.trim().length < 20) {
      setErrorMsg('Please provide at least 20 characters describing your promotional video.');
      return;
    }
    setStep('review');
  };

  const handleSubmit = async () => {
    setSubmitting(true);
    setErrorMsg('');
    try {
      const res = await apiFetch<{ referenceCode: string; message: string }>(
        '/api/youtube/campaigns',
        {
          method: 'POST',
          body: JSON.stringify({
            tierId: selectedTier.id,
            requiredViews,
            youtubeVideoUrl: youtubeVideoUrl.trim(),
            youtubeChannelUrl: youtubeChannelUrl.trim(),
            promotionDescription: promotionDescription.trim(),
          }),
        }
      );
      setYoutubeVideoUrl('');
      setYoutubeChannelUrl('');
      setPromotionDescription('');
      await onSuccess(res);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to submit promotion campaign.');
      setStep('form');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="yt-apply-modal-title"
    >
      <div className="relative w-full max-w-2xl rounded-2xl border border-white/15 bg-[#121614] text-white shadow-2xl overflow-hidden my-auto">
        <div className="px-6 py-5 border-b border-white/10 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#9EE855]/15 border border-[#9EE855]/30 text-[#9EE855] flex items-center justify-center shrink-0">
              <Youtube className="w-5 h-5" />
            </div>
            <div>
              <h2 id="yt-apply-modal-title" className="text-lg font-bold text-white">
                {step === 'form'
                  ? 'YouTube Promotion Campaign Application'
                  : 'Review Your Promotion Application'}
              </h2>
              <p className="text-xs text-[#9EA4A0]">
                {step === 'form'
                  ? 'Deadlines and server RAM tiers are automatically validated on submission.'
                  : 'Confirm all details before submitting for administrator review.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 rounded-lg border border-white/10 text-[#A7ADA9] hover:text-white hover:bg-white/5"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!user ? (
          <div className="p-6 sm:p-8 space-y-5 text-center">
            <div className="w-12 h-12 rounded-2xl bg-[#9EE855]/15 text-[#9EE855] flex items-center justify-center mx-auto">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div className="space-y-2">
              <h3 className="text-xl font-bold text-white">Sign in to Your HelzerX Account</h3>
              <p className="text-sm text-[#A7ADA9] max-w-md mx-auto">
                Promotion campaigns are linked directly to your Partner Portal account for verified view tracking, deadline monitoring, and server provisioning.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <Link
                to="/login"
                className="px-5 py-2.5 rounded-full bg-[#9EE855] text-[#0D0F0E] text-sm font-semibold hover:bg-[#8FDD42] whitespace-nowrap"
              >
                Sign In to Continue
              </Link>
              <Link
                to="/register"
                className="px-5 py-2.5 rounded-full border border-white/20 text-white text-sm font-semibold hover:bg-white/10 whitespace-nowrap"
              >
                Create Partner Account
              </Link>
            </div>
          </div>
        ) : step === 'form' ? (
          <form onSubmit={handleReview} className="p-6 space-y-5 max-h-[82vh] overflow-y-auto">
            {errorMsg && (
              <div className="p-3.5 rounded-xl bg-red-500/15 border border-red-400/30 text-red-200 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#D6DBD8] mb-1.5">
                  Selected Reward Tier
                </label>
                <select
                  value={selectedTier.id}
                  onChange={(e) => handleTierChange(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0D0C] border border-white/15 text-sm text-white focus:outline-none focus:border-[#9EE855]"
                >
                  {normalizedTiers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.views_label})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#D6DBD8] mb-1.5">
                  Selected View Target
                </label>
                <input
                  type="number"
                  required
                  min={selectedTier.min_views}
                  max={selectedTier.max_views}
                  step={50}
                  value={requiredViews}
                  onChange={(e) => setRequiredViews(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0D0C] border border-white/15 text-sm font-mono tabular-nums text-white focus:outline-none focus:border-[#9EE855]"
                />
                <input
                  type="range"
                  min={selectedTier.min_views}
                  max={selectedTier.max_views}
                  step={50}
                  value={Math.min(
                    selectedTier.max_views,
                    Math.max(selectedTier.min_views, requiredViews || selectedTier.min_views)
                  )}
                  onChange={(e) => setRequiredViews(Number(e.target.value))}
                  className="w-full mt-2 accent-[#9EE855]"
                />
                <div className="flex justify-between text-[11px] font-mono text-[#8D938F] tabular-nums">
                  <span>Min: {selectedTier.min_views.toLocaleString()}</span>
                  <span>Max: {selectedTier.max_views.toLocaleString()}</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#D6DBD8] mb-1.5">
                  YouTube Video URL
                </label>
                <input
                  type="url"
                  required
                  placeholder="https://www.youtube.com/watch?v=..."
                  value={youtubeVideoUrl}
                  onChange={(e) => setYoutubeVideoUrl(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0D0C] border border-white/15 text-sm text-white placeholder:text-[#666D69] focus:outline-none focus:border-[#9EE855]"
                />
                {parsedVideoId && (
                  <p className="mt-1 text-[11px] font-mono text-[#9EE855]">
                    Detected Video ID: {parsedVideoId}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#D6DBD8] mb-1.5">
                  YouTube Channel URL
                </label>
                <input
                  type="url"
                  required
                  placeholder="https://www.youtube.com/@yourchannel"
                  value={youtubeChannelUrl}
                  onChange={(e) => setYoutubeChannelUrl(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0D0C] border border-white/15 text-sm text-white placeholder:text-[#666D69] focus:outline-none focus:border-[#9EE855]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#D6DBD8] mb-1.5">
                Promotion Description
              </label>
              <textarea
                required
                rows={3}
                minLength={20}
                maxLength={2000}
                placeholder="Describe your video content, how HelzerX is showcased, call-to-action links in description, and target audience..."
                value={promotionDescription}
                onChange={(e) => setPromotionDescription(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0D0C] border border-white/15 text-sm text-white placeholder:text-[#666D69] focus:outline-none focus:border-[#9EE855]"
              />
            </div>

            {/* Automatic Live Calculation Summary */}
            <div className="rounded-xl border border-[#9EE855]/25 bg-[#9EE855]/[0.06] p-4 space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#9EE855]">
                Calculated Campaign Terms
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                <div>
                  <span className="text-[#9EA4A0] block">Required Views</span>
                  <strong className="font-mono text-sm text-white tabular-nums">
                    {(requiredViews || 0).toLocaleString()}
                  </strong>
                </div>
                <div>
                  <span className="text-[#9EA4A0] block">Reward RAM</span>
                  <strong className="font-mono text-sm text-[#9EE855] tabular-nums">
                    {selectedTier.reward_ram_gb}GB Server
                  </strong>
                </div>
                <div>
                  <span className="text-[#9EA4A0] block">Deadline</span>
                  <strong className="font-mono text-sm text-white tabular-nums">
                    {calculatedDeadlineDays} Days
                  </strong>
                </div>
                <div>
                  <span className="text-[#9EA4A0] block">Start Date</span>
                  <strong className="text-white block">On Approval</strong>
                  <span className="text-[11px] text-[#8D938F]">Est. {previewStartLabel}</span>
                </div>
                <div>
                  <span className="text-[#9EA4A0] block">End Date</span>
                  <strong className="text-white block">+{calculatedDeadlineDays} Days</strong>
                  <span className="text-[11px] text-[#8D938F]">Est. {previewEndLabel}</span>
                </div>
              </div>
              <p className="text-[11px] text-[#A7ADA9]">
                Note: The official campaign countdown begins the moment an administrator approves and activates your campaign.
              </p>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-full border border-white/15 text-xs font-semibold text-[#D6DBD8] hover:bg-white/5"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#9EE855] text-[#0D0F0E] text-xs font-semibold hover:bg-[#8FDD42] whitespace-nowrap"
              >
                <span>Review Application</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </form>
        ) : (
          <div className="p-6 space-y-5 max-h-[82vh] overflow-y-auto">
            {errorMsg && (
              <div className="p-3.5 rounded-xl bg-red-500/15 border border-red-400/30 text-red-200 text-xs">
                {errorMsg}
              </div>
            )}

            <div className="rounded-xl border border-white/10 bg-[#0B0D0C] p-5 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <span className="text-[#8D938F] block">Selected Reward Tier</span>
                  <strong className="text-sm text-[#9EE855]">{selectedTier.name}</strong>
                </div>
                <div>
                  <span className="text-[#8D938F] block">Required View Target</span>
                  <strong className="text-sm font-mono tabular-nums text-white">
                    {requiredViews.toLocaleString()} Views
                  </strong>
                </div>
                <div>
                  <span className="text-[#8D938F] block">Completion Deadline</span>
                  <strong className="text-sm font-mono tabular-nums text-white">
                    {calculatedDeadlineDays} Days from Activation
                  </strong>
                </div>
                <div>
                  <span className="text-[#8D938F] block">Projected Window (If Approved Today)</span>
                  <strong className="text-white">
                    {previewStartLabel} → {previewEndLabel}
                  </strong>
                </div>
              </div>

              <div className="pt-3 border-t border-white/10 space-y-2">
                <div>
                  <span className="text-[#8D938F] block">YouTube Video URL</span>
                  <span className="text-white break-all font-mono">{youtubeVideoUrl}</span>
                </div>
                <div>
                  <span className="text-[#8D938F] block">YouTube Channel URL</span>
                  <span className="text-white break-all font-mono">{youtubeChannelUrl}</span>
                </div>
                <div>
                  <span className="text-[#8D938F] block">Promotion Description</span>
                  <p className="text-[#D6DBD8] mt-1 leading-relaxed whitespace-pre-line">
                    {promotionDescription}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={() => setStep('form')}
                className="px-4 py-2.5 rounded-full border border-white/15 text-xs font-semibold text-[#D6DBD8] hover:bg-white/5"
              >
                Edit Details
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleSubmit}
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-[#9EE855] text-[#0D0F0E] text-xs font-semibold hover:bg-[#8FDD42] disabled:opacity-50 whitespace-nowrap"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{submitting ? 'Submitting...' : 'Submit Promotion Application'}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function UpdateProgressModal({
  campaign,
  defaultRequestCompletion = false,
  onClose,
  onSuccess,
}: {
  campaign: YoutubeCampaign | null;
  defaultRequestCompletion?: boolean;
  onClose: () => void;
  onSuccess: (msg: string) => Promise<void> | void;
}) {
  const { apiFetch } = useApp();
  const [youtubeVideoUrl, setYoutubeVideoUrl] = useState('');
  const [submittedViews, setSubmittedViews] = useState('');
  const [proofUrl, setProofUrl] = useState('');
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [creatorNote, setCreatorNote] = useState('');
  const [requestCompletion, setRequestCompletion] = useState(defaultRequestCompletion);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!campaign) return;
    setYoutubeVideoUrl(campaign.youtube_video_url);
    setSubmittedViews(
      String(
        defaultRequestCompletion
          ? Math.max(campaign.reported_views || 0, campaign.required_views)
          : campaign.reported_views || campaign.verified_views || ''
      )
    );
    setProofUrl('');
    setProofFile(null);
    setCreatorNote('');
    setRequestCompletion(defaultRequestCompletion);
    setErrorMsg('');
  }, [campaign, defaultRequestCompletion]);

  if (!campaign) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!parseYouTubeVideoId(youtubeVideoUrl)) {
      setErrorMsg('Please provide a valid YouTube video URL.');
      return;
    }
    const viewsNum = Number.parseInt(submittedViews, 10);
    if (!Number.isFinite(viewsNum) || viewsNum < 0) {
      setErrorMsg('Please enter a valid current view count.');
      return;
    }
    if (proofUrl.trim() && !isValidSafeHttpUrl(proofUrl)) {
      setErrorMsg('Proof link must start with https:// or http://.');
      return;
    }

    setSaving(true);
    try {
      const fd = new FormData();
      fd.append('youtubeVideoUrl', youtubeVideoUrl.trim());
      fd.append('submittedViews', String(viewsNum));
      if (proofUrl.trim()) fd.append('proofUrl', proofUrl.trim());
      if (creatorNote.trim()) fd.append('creatorNote', creatorNote.trim());
      fd.append('requestCompletion', String(requestCompletion));
      if (proofFile) fd.append('proofFile', proofFile);

      const res = await apiFetch<{ message: string }>(
        `/api/youtube/campaigns/${campaign.id}/progress`,
        {
          method: 'POST',
          body: fd,
        }
      );
      await onSuccess(res.message);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to submit progress update.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm overflow-y-auto"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-xl rounded-2xl border border-white/15 bg-[#121614] text-white shadow-2xl overflow-hidden my-auto">
        <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between">
          <div>
            <p className="font-mono text-xs text-[#9EE855]">{campaign.reference_code}</p>
            <h3 className="text-base font-bold text-white">
              Submit View Count Proof & Progress Update
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 rounded-lg border border-white/10 text-[#A7ADA9] hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-500/15 border border-red-400/30 text-red-200 text-xs">
              {errorMsg}
            </div>
          )}

          <div className="rounded-xl bg-[#0B0D0C] border border-white/10 p-3.5 flex items-center justify-between text-xs">
            <span className="text-[#9EA4A0]">Target to Complete</span>
            <span className="font-mono font-bold text-white tabular-nums">
              {campaign.verified_views.toLocaleString()} / {campaign.required_views.toLocaleString()} verified views
            </span>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#D6DBD8] mb-1.5">
              YouTube Video URL
            </label>
            <input
              type="url"
              required
              value={youtubeVideoUrl}
              onChange={(e) => setYoutubeVideoUrl(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0D0C] border border-white/15 text-sm text-white"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#D6DBD8] mb-1.5">
                Current Legitimate View Count
              </label>
              <input
                type="number"
                required
                min={0}
                value={submittedViews}
                onChange={(e) => setSubmittedViews(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0D0C] border border-white/15 text-sm font-mono tabular-nums text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#D6DBD8] mb-1.5">
                Analytics Proof Link (Optional)
              </label>
              <input
                type="url"
                placeholder="https://studio.youtube.com/..."
                value={proofUrl}
                onChange={(e) => setProofUrl(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0D0C] border border-white/15 text-sm text-white placeholder:text-[#666D69]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#D6DBD8] mb-1.5">
              Upload YouTube Studio Analytics Screenshot (PNG/JPG/PDF, Optional)
            </label>
            <label className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-[#0B0D0C] border border-dashed border-white/20 text-xs text-[#A7ADA9] cursor-pointer hover:border-[#9EE855]/50">
              <span className="inline-flex items-center gap-2 truncate">
                <FileUp className="w-4 h-4 text-[#9EE855] shrink-0" />
                <span className="truncate">
                  {proofFile ? proofFile.name : 'Choose screenshot or PDF report'}
                </span>
              </span>
              <input
                type="file"
                accept=".png,.jpg,.jpeg,.pdf"
                onChange={(e) => setProofFile(e.target.files?.[0] || null)}
                className="hidden"
              />
              <span className="px-2.5 py-1 rounded-md bg-white/10 text-white shrink-0">Browse</span>
            </label>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#D6DBD8] mb-1.5">
              Creator Notes (Optional)
            </label>
            <textarea
              rows={2}
              placeholder="Add any context for the administrator verifying your video views..."
              value={creatorNote}
              onChange={(e) => setCreatorNote(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl bg-[#0B0D0C] border border-white/15 text-sm text-white placeholder:text-[#666D69]"
            />
          </div>

          <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#9EE855]/[0.06] border border-[#9EE855]/20 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={requestCompletion}
              onChange={(e) => setRequestCompletion(e.target.checked)}
              className="mt-0.5 accent-[#9EE855]"
            />
            <span>
              <strong className="text-white block">Request Campaign Completion Verification</strong>
              <span className="text-[#A7ADA9]">
                Check this if your video has reached {campaign.required_views.toLocaleString()} views and is ready for final reward verification.
              </span>
            </span>
          </label>

          <p className="text-[11px] text-[#8D938F]">
            Rewards are never auto-approved from self-reported numbers. All view submissions are audited by a HelzerX administrator.
          </p>

          <div className="flex justify-end gap-3 pt-2 border-t border-white/10">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-full border border-white/15 text-xs font-semibold text-[#D6DBD8]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-[#9EE855] text-[#0D0F0E] text-xs font-semibold hover:bg-[#8FDD42] disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{saving ? 'Submitting...' : 'Submit Verification Proof'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function ClaimRewardModal({
  campaign,
  onClose,
  onSuccess,
}: {
  campaign: YoutubeCampaign | null;
  onClose: () => void;
  onSuccess: (msg: string) => Promise<void> | void;
}) {
  const { apiFetch } = useApp();
  const [preferredRegion, setPreferredRegion] = useState('US East (Virginia)');
  const [serverPurpose, setServerPurpose] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    setErrorMsg('');
    setServerPurpose('');
  }, [campaign]);

  if (!campaign) return null;

  const hasClaim = Boolean(campaign.claim_id);
  const claimStatus = campaign.claim_status;

  const handleSubmitClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg('');
    try {
      const res = await apiFetch<{ message: string }>(
        `/api/youtube/campaigns/${campaign.id}/claim`,
        {
          method: 'POST',
          body: JSON.stringify({
            preferredRegion,
            serverPurpose: serverPurpose.trim(),
          }),
        }
      );
      await onSuccess(res.message);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to submit reward claim.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelivery = async () => {
    if (!campaign.claim_id) return;
    setSubmitting(true);
    setErrorMsg('');
    try {
      const res = await apiFetch<{ message: string }>(
        `/api/youtube/claims/${campaign.claim_id}/confirm-delivery`,
        { method: 'POST' }
      );
      await onSuccess(res.message);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to activate reward.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm overflow-y-auto"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-lg rounded-2xl border border-white/15 bg-[#121614] text-white shadow-2xl overflow-hidden my-auto">
        <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between">
          <div>
            <p className="font-mono text-xs text-[#9EE855]">{campaign.reference_code}</p>
            <h3 className="text-base font-bold text-white">
              {campaign.reward_ram_gb}GB Server Hosting Reward
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 rounded-lg border border-white/10 text-[#A7ADA9] hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-500/15 border border-red-400/30 text-red-200 text-xs">
              {errorMsg}
            </div>
          )}

          {campaign.status === 'Completed' && (!hasClaim || claimStatus === 'Rejected') ? (
            <form onSubmit={handleSubmitClaim} className="space-y-4">
              {claimStatus === 'Rejected' && campaign.claim_admin_note && (
                <div className="p-3 rounded-xl bg-red-500/15 border border-red-400/30 text-xs text-red-200">
                  <strong>Previous Claim Note:</strong> {campaign.claim_admin_note}
                </div>
              )}
              <div className="rounded-xl bg-[#9EE855]/[0.08] border border-[#9EE855]/25 p-4 text-xs space-y-1">
                <p className="font-semibold text-[#9EE855]">Campaign Verified & Completed</p>
                <p className="text-[#D6DBD8]">
                  You achieved{' '}
                  <strong className="font-mono tabular-nums text-white">
                    {campaign.verified_views.toLocaleString()}
                  </strong>{' '}
                  verified views and unlocked a free{' '}
                  <strong className="text-white">{campaign.reward_ram_gb}GB RAM Server</strong>.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#D6DBD8] mb-1.5">
                  Preferred Server Location
                </label>
                <select
                  value={preferredRegion}
                  onChange={(e) => setPreferredRegion(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0D0C] border border-white/15 text-sm text-white"
                >
                  <option>US East (Virginia)</option>
                  <option>US West (Oregon)</option>
                  <option>EU Central (Frankfurt)</option>
                  <option>EU West (London)</option>
                  <option>Asia Pacific (Singapore)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#D6DBD8] mb-1.5">
                  Intended Server Workload / Game / Application
                </label>
                <textarea
                  required
                  minLength={5}
                  rows={3}
                  placeholder="e.g. Community Minecraft SMP cluster, Modded Survival Server, or Web App Staging Environment..."
                  value={serverPurpose}
                  onChange={(e) => setServerPurpose(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0D0C] border border-white/15 text-sm text-white placeholder:text-[#666D69]"
                />
              </div>

              <div className="flex justify-end gap-3 pt-2 border-t border-white/10">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-full border border-white/15 text-xs font-semibold text-[#D6DBD8]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#9EE855] text-[#0D0F0E] text-xs font-semibold hover:bg-[#8FDD42] disabled:opacity-50"
                >
                  <Gift className="w-4 h-4" />
                  <span>{submitting ? 'Submitting...' : 'Request Reward Provisioning'}</span>
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-4 text-xs">
              <div className="rounded-xl bg-[#0B0D0C] border border-white/10 p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[#8D938F]">Claim Status</span>
                  <span className="font-semibold text-[#9EE855]">{claimStatus || campaign.status}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#8D938F]">Allocated RAM</span>
                  <span className="font-mono font-bold text-white tabular-nums">
                    {campaign.reward_ram_gb}GB RAM
                  </span>
                </div>
                {campaign.claim_preferred_region && (
                  <div className="flex items-center justify-between">
                    <span className="text-[#8D938F]">Requested Region</span>
                    <span className="text-white">{campaign.claim_preferred_region}</span>
                  </div>
                )}
                {campaign.assigned_server_name && (
                  <div className="pt-2 border-t border-white/10 space-y-1.5">
                    <p className="text-[#9EE855] font-semibold">Assigned Server Provisioning</p>
                    <p className="text-white">
                      <strong>Server ID:</strong>{' '}
                      <span className="font-mono">{campaign.assigned_server_name}</span>
                    </p>
                    {campaign.assigned_server_node && (
                      <p className="text-[#D6DBD8]">
                        <strong>Node / Location:</strong> {campaign.assigned_server_node}
                      </p>
                    )}
                    {campaign.assigned_server_specs && (
                      <p className="text-[#D6DBD8]">
                        <strong>Specifications:</strong> {campaign.assigned_server_specs}
                      </p>
                    )}
                    {campaign.provisioning_url && (
                      <a
                        href={campaign.provisioning_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-[#9EE855] underline pt-1"
                      >
                        <span>Open HelzerX Server Panel</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>
                )}
                {campaign.claim_admin_note && (
                  <p className="text-[#A7ADA9] pt-2 border-t border-white/10">
                    <strong className="text-white">Administrator Note:</strong>{' '}
                    {campaign.claim_admin_note}
                  </p>
                )}
              </div>

              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-full border border-white/15 text-xs font-semibold text-[#D6DBD8]"
                >
                  Close
                </button>
                {claimStatus === 'Approved' && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleConfirmDelivery}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#9EE855] text-[#0D0F0E] text-xs font-semibold hover:bg-[#8FDD42]"
                  >
                    <Server className="w-4 h-4" />
                    <span>{submitting ? 'Claiming...' : 'Claim & Activate Server'}</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function CreatorYoutubeDashboard({
  dashboard,
  loading,
  onOpenApply,
  onRefresh,
  variant = 'dark',
}: {
  dashboard: YoutubeDashboardData | null;
  loading: boolean;
  onOpenApply: () => void;
  onRefresh: () => Promise<void>;
  variant?: 'dark' | 'light';
}) {
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [progressCampaign, setProgressCampaign] = useState<YoutubeCampaign | null>(null);
  const [requestCompletionMode, setRequestCompletionMode] = useState(false);
  const [claimCampaign, setClaimCampaign] = useState<YoutubeCampaign | null>(null);
  const [toastMsg, setToastMsg] = useState('');

  const isDark = variant === 'dark';

  const campaigns = dashboard?.campaigns || [];
  const filteredCampaigns = useMemo(() => {
    if (statusFilter === 'ALL') return campaigns;
    return campaigns.filter((c) => c.status === statusFilter);
  }, [campaigns, statusFilter]);

  const handleActionSuccess = async (msg: string) => {
    setToastMsg(msg);
    await onRefresh();
  };

  const summary = dashboard?.summary || {
    totalActiveCampaigns: 0,
    completedCampaigns: 0,
    totalViewsEarned: 0,
    totalRamRewardsEarned: 0,
    totalCampaigns: 0,
  };

  return (
    <div className="space-y-6">
      {toastMsg && (
        <div
          className={`p-4 rounded-xl border text-xs flex items-center justify-between gap-3 ${
            isDark
              ? 'bg-[#9EE855]/15 border-[#9EE855]/35 text-[#D8FFAA]'
              : 'bg-[#E9FAD6] border-[#C5E8A1] text-[#1D5610]'
          }`}
        >
          <span className="inline-flex items-center gap-2 font-medium">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{toastMsg}</span>
          </span>
          <button
            type="button"
            onClick={() => setToastMsg('')}
            className="text-xs underline opacity-80 hover:opacity-100"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* KPI Metrics Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            label: 'Total Active Campaigns',
            value: summary.totalActiveCampaigns.toLocaleString(),
            sub: `${summary.totalCampaigns} total submitted`,
          },
          {
            label: 'Completed Campaigns',
            value: summary.completedCampaigns.toLocaleString(),
            sub: 'Target views verified',
          },
          {
            label: 'Total Views Earned',
            value: summary.totalViewsEarned.toLocaleString(),
            sub: 'Verified legitimate views',
          },
          {
            label: 'Total RAM Rewards Earned',
            value: `${summary.totalRamRewardsEarned} GB`,
            sub: 'Delivered server capacity',
          },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className={`rounded-2xl border p-5 ${
              isDark
                ? 'bg-white/[0.04] backdrop-blur-md border-white/10 text-white'
                : 'bg-white border-[#E6E8E6] text-[#111312]'
            }`}
          >
            <p className={`text-xs ${isDark ? 'text-[#9EA4A0]' : 'text-[#5A605C]'}`}>{kpi.label}</p>
            <p className="mt-2 font-mono text-2xl sm:text-3xl font-bold tabular-nums">
              {kpi.value}
            </p>
            <p className={`mt-1 text-[11px] ${isDark ? 'text-[#767D78]' : 'text-[#767D78]'}`}>
              {kpi.sub}
            </p>
          </div>
        ))}
      </div>

      {/* Filter Bar & New Campaign Action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {['ALL', ...YOUTUBE_CAMPAIGN_STATUSES].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                statusFilter === st
                  ? isDark
                    ? 'bg-[#9EE855] text-[#0D0F0E] font-semibold'
                    : 'bg-[#0D0F0E] text-white font-semibold'
                  : isDark
                    ? 'bg-white/[0.05] text-[#A7ADA9] hover:bg-white/10 hover:text-white'
                    : 'bg-[#F4F6F4] text-[#4A504C] hover:bg-[#E8ECE8]'
              }`}
            >
              {st === 'ALL' ? `All (${campaigns.length})` : st}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onOpenApply}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full bg-[#9EE855] text-[#0D0F0E] text-xs font-semibold hover:bg-[#8FDD42] whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>New Promotion Campaign</span>
        </button>
      </div>

      {/* Campaign Cards */}
      {loading ? (
        <div className="space-y-4">
          <div
            className={`h-40 rounded-2xl border animate-pulse ${
              isDark ? 'bg-white/[0.03] border-white/10' : 'bg-white border-[#E6E8E6]'
            }`}
          />
        </div>
      ) : filteredCampaigns.length === 0 ? (
        <div
          className={`rounded-2xl border p-10 text-center ${
            isDark
              ? 'bg-white/[0.03] border-white/10 text-[#A7ADA9]'
              : 'bg-white border-[#E6E8E6] text-[#5A605C]'
          }`}
        >
          <Youtube
            className={`w-9 h-9 mx-auto mb-3 ${isDark ? 'text-[#9EE855]' : 'text-[#2B7A19]'}`}
          />
          <h3 className={`text-base font-bold ${isDark ? 'text-white' : 'text-[#111312]'}`}>
            {campaigns.length === 0
              ? 'No YouTube promotion campaigns yet'
              : `No campaigns with status "${statusFilter}"`}
          </h3>
          <p className="mt-1 text-sm max-w-md mx-auto">
            {campaigns.length === 0
              ? 'Select a server RAM reward tier, submit your YouTube promotional video, and track verified views in real time.'
              : 'Try selecting another status filter or start a new promotional campaign.'}
          </p>
          <button
            type="button"
            onClick={onOpenApply}
            className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#9EE855] text-[#0D0F0E] text-xs font-semibold hover:bg-[#8FDD42]"
          >
            <Plus className="w-4 h-4" />
            <span>Apply for a Campaign</span>
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredCampaigns.map((c) => {
            const stats = getCampaignProgressStats({
              verifiedViews: c.verified_views,
              requiredViews: c.required_views,
              deadlineDays: c.deadline_days,
              expiresAt: c.expires_at,
              status: c.status,
            });
            const hasUnverifiedIncrease = c.reported_views > c.verified_views;

            return (
              <div
                key={c.id}
                className={`rounded-2xl border p-5 sm:p-6 space-y-5 ${
                  isDark
                    ? 'bg-white/[0.04] backdrop-blur-md border-white/10 text-white'
                    : 'bg-white border-[#E6E8E6] text-[#111312]'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`font-mono font-semibold ${
                          isDark ? 'text-[#9EE855]' : 'text-[#2B7A19]'
                        }`}
                      >
                        {c.reference_code}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className={isDark ? 'text-[#A7ADA9]' : 'text-[#5A605C]'}>
                        {c.tier_name} ({c.reward_ram_gb}GB Server)
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className={`font-mono tabular-nums ${isDark ? 'text-[#A7ADA9]' : 'text-[#5A605C]'}`}>
                        {c.deadline_days} Day Window
                      </span>
                    </div>
                    <h3 className="text-base font-bold truncate">{c.promotion_description}</h3>
                    <div className="flex flex-wrap items-center gap-4 text-xs pt-0.5">
                      <a
                        href={c.youtube_video_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`inline-flex items-center gap-1 underline underline-offset-4 ${
                          isDark ? 'text-[#D6DBD8] hover:text-[#9EE855]' : 'text-[#111312] hover:text-[#2B7A19]'
                        }`}
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>Watch Submitted Video</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                      <a
                        href={c.youtube_channel_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`inline-flex items-center gap-1 ${
                          isDark ? 'text-[#9EA4A0] hover:text-white' : 'text-[#5A605C] hover:text-[#111312]'
                        }`}
                      >
                        <span>Channel Link</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>

                  <YoutubeCampaignStatusBadge status={c.status} dark={isDark} />
                </div>

                {/* Progress Bar & Real-Time Counters */}
                <div
                  className={`rounded-xl border p-4 space-y-3 ${
                    isDark ? 'bg-[#0B0D0C]/80 border-white/10' : 'bg-[#FAFBF9] border-[#ECEEEC]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                      <span>
                        Current Views:{' '}
                        <strong className="font-mono tabular-nums">
                          {c.verified_views.toLocaleString()}
                        </strong>
                      </span>
                      <span>
                        Required Views:{' '}
                        <strong className="font-mono tabular-nums">
                          {c.required_views.toLocaleString()}
                        </strong>
                      </span>
                      <span>
                        Progress:{' '}
                        <strong
                          className={`font-mono tabular-nums ${
                            isDark ? 'text-[#9EE855]' : 'text-[#2B7A19]'
                          }`}
                        >
                          {stats.progressPercent}%
                        </strong>
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono tabular-nums">
                      <span>Remaining Views: {stats.remainingViews.toLocaleString()}</span>
                      <span>
                        Remaining Days:{' '}
                        {c.status === 'Pending Approval'
                          ? `${c.deadline_days} (starts on approval)`
                          : stats.remainingDays}
                      </span>
                    </div>
                  </div>

                  <div
                    className={`h-2.5 rounded-full overflow-hidden ${
                      isDark ? 'bg-white/10' : 'bg-[#E6E8E6]'
                    }`}
                  >
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#2B7A19] to-[#9EE855] transition-all duration-300"
                      style={{ width: `${stats.progressPercent}%` }}
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className={isDark ? 'text-[#8D938F]' : 'text-[#5A605C]'}>
                      {c.started_at && c.expires_at
                        ? `Active Window: ${c.started_at.slice(0, 10)} → ${c.expires_at.slice(0, 10)}`
                        : 'Countdown starts once approved by HelzerX administration.'}
                    </span>
                    {hasUnverifiedIncrease && (
                      <span className={isDark ? 'text-amber-300' : 'text-amber-700'}>
                        Reported proof: {c.reported_views.toLocaleString()} views (awaiting admin verification)
                      </span>
                    )}
                  </div>
                </div>

                {/* Admin Note / Suspension / Server Assignment Info */}
                {(c.admin_note || c.suspension_reason || c.assigned_server_name) && (
                  <div
                    className={`rounded-xl border p-3.5 text-xs space-y-1 ${
                      isDark ? 'bg-white/[0.03] border-white/10' : 'bg-[#F7F8F7] border-[#E6E8E6]'
                    }`}
                  >
                    {c.suspension_reason && (
                      <p className={isDark ? 'text-red-300' : 'text-red-700'}>
                        <strong>Suspension Notice:</strong> {c.suspension_reason}
                      </p>
                    )}
                    {c.admin_note && (
                      <p className={isDark ? 'text-[#C4C9C6]' : 'text-[#4A504C]'}>
                        <strong>Administrator Note:</strong> {c.admin_note}
                      </p>
                    )}
                    {c.assigned_server_name && (
                      <p className={isDark ? 'text-[#9EE855]' : 'text-[#2B7A19]'}>
                        <strong>Provisioned Server:</strong> {c.assigned_server_name}
                        {c.assigned_server_node ? ` (${c.assigned_server_node})` : ''}
                        {c.claim_status ? ` · Status: ${c.claim_status}` : ''}
                      </p>
                    )}
                  </div>
                )}

                {/* Campaign Actions */}
                <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
                  {c.status === 'Active' && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setRequestCompletionMode(false);
                          setProgressCampaign(c);
                        }}
                        className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full border text-xs font-semibold transition-colors ${
                          isDark
                            ? 'border-white/15 text-white hover:bg-white/10'
                            : 'border-[#D4D8D5] text-[#111312] hover:bg-[#F7F8F7]'
                        }`}
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>Update View Progress</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRequestCompletionMode(true);
                          setProgressCampaign(c);
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#9EE855] text-[#0D0F0E] text-xs font-semibold hover:bg-[#8FDD42]"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Request Completion Verification</span>
                      </button>
                    </>
                  )}

                  {c.status === 'Completed' && (
                    <button
                      type="button"
                      onClick={() => setClaimCampaign(c)}
                      className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-[#9EE855] text-[#0D0F0E] text-xs font-semibold hover:bg-[#8FDD42]"
                    >
                      <Gift className="w-3.5 h-3.5" />
                      <span>Claim {c.reward_ram_gb}GB Server Reward</span>
                    </button>
                  )}

                  {(c.status === 'Reward Pending' || c.status === 'Reward Claimed') && (
                    <button
                      type="button"
                      onClick={() => setClaimCampaign(c)}
                      className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-semibold ${
                        c.claim_status === 'Approved'
                          ? 'bg-[#9EE855] text-[#0D0F0E] hover:bg-[#8FDD42]'
                          : isDark
                            ? 'border border-white/15 text-white hover:bg-white/10'
                            : 'border border-[#D4D8D5] text-[#111312] hover:bg-[#F7F8F7]'
                      }`}
                    >
                      <Server className="w-3.5 h-3.5" />
                      <span>
                        {c.claim_status === 'Approved'
                          ? 'Activate Approved Server'
                          : 'View Reward Details'}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Recent Verification Submissions */}
      {dashboard && dashboard.verifications.length > 0 && (
        <div
          className={`rounded-2xl border overflow-hidden ${
            isDark
              ? 'bg-white/[0.03] border-white/10 text-white'
              : 'bg-white border-[#E6E8E6] text-[#111312]'
          }`}
        >
          <div
            className={`px-5 py-4 border-b flex items-center justify-between ${
              isDark ? 'border-white/10' : 'border-[#ECEEEC]'
            }`}
          >
            <h3 className="text-sm font-bold">View Verification Submissions</h3>
            <span className="text-xs font-mono text-[#8D938F]">
              {dashboard.verifications.length} records
            </span>
          </div>
          <div className="divide-y divide-white/10">
            {dashboard.verifications.slice(0, 8).map((v) => (
              <div
                key={v.id}
                className={`px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs ${
                  !isDark ? 'border-b border-[#ECEEEC] last:border-b-0' : ''
                }`}
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className={`font-mono font-semibold ${isDark ? 'text-[#9EE855]' : 'text-[#2B7A19]'}`}>
                      {v.reference_code}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      Submitted: {v.submitted_views.toLocaleString()} views
                    </span>
                    {v.verified_views !== null && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums font-semibold">
                          Verified: {v.verified_views.toLocaleString()}
                        </span>
                      </>
                    )}
                  </div>
                  {v.admin_note && (
                    <p className={isDark ? 'text-[#9EA4A0]' : 'text-[#5A605C]'}>
                      Note: {v.admin_note}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-3">
                  {v.proof_document_id && (
                    <a
                      href={`/api/documents/${v.proof_document_id}/download`}
                      className="underline text-[11px] opacity-80 hover:opacity-100"
                    >
                      Proof File
                    </a>
                  )}
                  <span
                    className={`font-semibold ${
                      v.status === 'Verified'
                        ? isDark
                          ? 'text-[#9EE855]'
                          : 'text-[#2B7A19]'
                        : v.status === 'Rejected'
                          ? isDark
                            ? 'text-red-300'
                            : 'text-red-700'
                          : isDark
                            ? 'text-amber-300'
                            : 'text-amber-700'
                    }`}
                  >
                    {v.status}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <UpdateProgressModal
        campaign={progressCampaign}
        defaultRequestCompletion={requestCompletionMode}
        onClose={() => setProgressCampaign(null)}
        onSuccess={handleActionSuccess}
      />

      <ClaimRewardModal
        campaign={claimCampaign}
        onClose={() => setClaimCampaign(null)}
        onSuccess={handleActionSuccess}
      />
    </div>
  );
}

export function YoutubeProgramPublicPage() {
  const { user, apiFetch } = useApp();
  const [tiers, setTiers] = useState<YoutubeRewardTier[]>([]);
  const [milestones, setMilestones] = useState(DEADLINE_MILESTONES);
  const [youtubeApiConfigured, setYoutubeApiConfigured] = useState(false);
  const [dashboard, setDashboard] = useState<YoutubeDashboardData | null>(null);
  const [dashboardLoading, setDashboardLoading] = useState(false);

  const [calcViews, setCalcViews] = useState<number>(3000);
  const [applyModalOpen, setApplyModalOpen] = useState(false);
  const [applyTierId, setApplyTierId] = useState<string | undefined>(undefined);
  const [applyTargetViews, setApplyTargetViews] = useState<number | undefined>(undefined);
  const [submitBanner, setSubmitBanner] = useState<{ referenceCode: string; message: string } | null>(
    null
  );

  const loadProgram = useCallback(async () => {
    try {
      const res = await fetch('/api/youtube/program');
      if (res.ok) {
        const data = (await res.json()) as ProgramBootstrapResponse;
        setTiers(data.tiers);
        if (data.milestones?.length) setMilestones(data.milestones);
        setYoutubeApiConfigured(data.youtubeApiConfigured);
      }
    } catch (err) {
      console.error('Failed to load YouTube program:', err);
    }
  }, []);

  const loadDashboard = useCallback(async () => {
    if (!user) {
      setDashboard(null);
      return;
    }
    setDashboardLoading(true);
    try {
      const data = await apiFetch<YoutubeDashboardData>('/api/youtube/dashboard');
      setDashboard(data);
    } catch (err) {
      console.error('Failed to load creator dashboard:', err);
    } finally {
      setDashboardLoading(false);
    }
  }, [user, apiFetch]);

  useEffect(() => {
    loadProgram();
  }, [loadProgram]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const effectiveTiers = useMemo(() => getTierFromApiOrFallback(tiers), [tiers]);
  const standardTiers = useMemo(
    () => effectiveTiers.filter((t) => !t.is_flagship),
    [effectiveTiers]
  );
  const flagshipTier = useMemo(
    () => effectiveTiers.find((t) => Boolean(t.is_flagship)),
    [effectiveTiers]
  );

  const calcDeadlineDays = calculateCampaignDeadlineDays(calcViews);
  const calcMatchingTier = useMemo(() => {
    return (
      effectiveTiers.find((t) => calcViews >= t.min_views && calcViews <= t.max_views) ||
      effectiveTiers[effectiveTiers.length - 1]
    );
  }, [effectiveTiers, calcViews]);

  const openApplyForTier = (tier: YoutubeRewardTier, target?: number) => {
    setApplyTierId(tier.id);
    setApplyTargetViews(target ?? tier.max_views);
    setApplyModalOpen(true);
  };

  return (
    <div className="bg-[#0B0D0C] text-white min-h-screen">
      {/* HERO SECTION */}
      <section className="relative overflow-hidden border-b border-white/10 pt-12 pb-16 lg:pt-16 lg:pb-20">
        <div
          className="pointer-events-none absolute inset-0 opacity-30"
          style={{
            backgroundImage:
              'radial-gradient(circle at 20% 20%, rgba(158, 232, 85, 0.16), transparent 45%), radial-gradient(circle at 80% 10%, rgba(43, 122, 25, 0.2), transparent 40%)',
          }}
        />
        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          {submitBanner && (
            <div className="mb-8 rounded-2xl border border-[#9EE855]/40 bg-[#9EE855]/15 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-[#9EE855] shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-bold text-white">
                    Application Submitted · {submitBanner.referenceCode}
                  </p>
                  <p className="text-xs text-[#D8FFAA] mt-0.5">{submitBanner.message}</p>
                </div>
              </div>
              <a
                href="#creator-dashboard"
                className="px-4 py-2 rounded-full bg-[#9EE855] text-[#0D0F0E] text-xs font-semibold hover:bg-[#8FDD42]"
              >
                View in Creator Dashboard
              </a>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35 }}
              className="lg:col-span-7 space-y-6"
            >
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#9EE855]">
                HelzerX Technologies · Partner Creator Ecosystem
              </p>
              <h1 className="font-display-condensed text-5xl sm:text-6xl lg:text-[64px] font-extrabold uppercase leading-[0.95] text-white">
                YouTube Promotion{' '}
                <span className="text-[#9EE855]">Program</span>
              </h1>
              <p className="text-base text-[#B6BCB8] max-w-2xl leading-relaxed">
                Promote HelzerX Cloud and Partner Infrastructure on your YouTube channel and earn dedicated high-RAM server hosting resources—scaling from{' '}
                <strong className="text-white">8GB</strong> up to{' '}
                <strong className="text-[#9EE855]">48GB Server Clusters</strong> based on verified legitimate video views.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => openApplyForTier(effectiveTiers[0])}
                  className="inline-flex items-center gap-2 px-6 py-3.5 rounded-full bg-[#9EE855] text-[#0D0F0E] text-sm font-semibold hover:bg-[#8FDD42] transition-colors whitespace-nowrap"
                >
                  <span>Apply for Promotion Campaign</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <a
                  href="#reward-tiers"
                  className="inline-flex items-center gap-2 px-6 py-3.5 rounded-full border border-white/15 bg-white/[0.04] text-white text-sm font-semibold hover:bg-white/10 transition-colors whitespace-nowrap"
                >
                  <span>Explore 11 Reward Tiers</span>
                </a>
                <a
                  href="#creator-dashboard"
                  className="inline-flex items-center gap-2 px-4 py-3 text-sm font-semibold text-[#C4C9C6] hover:text-[#9EE855] transition-colors whitespace-nowrap"
                >
                  <span>Creator Dashboard</span>
                </a>
              </div>

              <div className="grid grid-cols-3 gap-4 pt-4 border-t border-white/10 max-w-xl text-xs">
                <div>
                  <span className="text-[#8D938F] block">Reward Range</span>
                  <strong className="font-mono text-base text-white tabular-nums">8GB – 48GB</strong>
                </div>
                <div>
                  <span className="text-[#8D938F] block">Campaign Deadlines</span>
                  <strong className="font-mono text-base text-white tabular-nums">4 – 20 Days</strong>
                </div>
                <div>
                  <span className="text-[#8D938F] block">Verification</span>
                  <strong className="text-base text-[#9EE855]">
                    {youtubeApiConfigured ? 'API + Admin Audit' : 'Admin Verified'}
                  </strong>
                </div>
              </div>
            </motion.div>

            {/* Interactive Live Calculator Glass Card */}
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, delay: 0.05 }}
              className="lg:col-span-5 rounded-2xl border border-white/15 bg-white/[0.05] backdrop-blur-xl p-6 sm:p-7 space-y-5 shadow-[0_24px_60px_rgba(0,0,0,0.45)]"
            >
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#9EE855]">
                    Live Reward Calculator
                  </p>
                  <h2 className="text-lg font-bold text-white mt-0.5">
                    Estimate Server RAM & Deadline
                  </h2>
                </div>
                <Sliders className="w-5 h-5 text-[#9EE855]" />
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="calc-views-input" className="text-[#B6BCB8] font-medium">
                    Target YouTube Views
                  </label>
                  <input
                    id="calc-views-input"
                    type="number"
                    min={500}
                    max={60000}
                    step={100}
                    value={calcViews}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (Number.isFinite(val)) {
                        setCalcViews(Math.min(60000, Math.max(500, val)));
                      }
                    }}
                    className="w-28 px-3 py-1.5 rounded-lg bg-[#0B0D0C] border border-white/15 text-right font-mono text-sm font-bold text-white tabular-nums"
                  />
                </div>
                <input
                  type="range"
                  min={500}
                  max={60000}
                  step={500}
                  value={calcViews}
                  onChange={(e) => setCalcViews(Number(e.target.value))}
                  className="w-full accent-[#9EE855]"
                />
                <div className="flex flex-wrap gap-1.5">
                  {[500, 1000, 3000, 10000, 30000, 60000].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setCalcViews(preset)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-mono tabular-nums transition-colors ${
                        calcViews === preset
                          ? 'bg-[#9EE855] text-[#0D0F0E] font-bold'
                          : 'bg-white/[0.06] text-[#C4C9C6] hover:bg-white/10'
                      }`}
                    >
                      {preset.toLocaleString()}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-xl bg-[#0B0D0C]/90 border border-white/10 p-4 grid grid-cols-2 gap-4">
                <div>
                  <span className="text-[11px] text-[#8D938F] block">Unlocked Server Reward</span>
                  <strong className="font-mono text-2xl font-bold text-[#9EE855] tabular-nums">
                    {calcMatchingTier?.reward_ram_gb}GB Server
                  </strong>
                  <span className="text-[11px] text-[#A7ADA9] block mt-0.5">
                    {calcMatchingTier?.views_label}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-[#8D938F] block">Completion Deadline</span>
                  <strong className="font-mono text-2xl font-bold text-white tabular-nums">
                    {calcDeadlineDays} Days
                  </strong>
                  <span className="text-[11px] text-[#A7ADA9] block mt-0.5">
                    Starts on admin approval
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => calcMatchingTier && openApplyForTier(calcMatchingTier, calcViews)}
                className="w-full py-3 rounded-full bg-white text-[#0D0F0E] text-xs font-bold hover:bg-[#E9FAD6] transition-colors inline-flex items-center justify-center gap-2"
              >
                <span>Apply With {calcViews.toLocaleString()} Views Target</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </motion.div>
          </div>
        </div>
      </section>

      {/* SECTION 1: 11 PROMOTION CAMPAIGN REWARD TIERS */}
      <section id="reward-tiers" className="py-16 lg:py-20 border-b border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#9EE855]">
                Promotion Campaign Rewards
              </p>
              <h2 className="mt-2 text-3xl sm:text-4xl font-bold tracking-tight text-white">
                Eleven transparent view tiers,{' '}
                <span className="text-[#9EE855]">instant server scaling.</span>
              </h2>
              <p className="mt-2.5 text-sm text-[#A7ADA9] leading-relaxed">
                Choose the view target that matches your channel reach. Every tier displays its exact required views, RAM allocation, and maximum campaign completion deadline.
              </p>
            </div>
            <span className="text-xs text-[#9EA4A0] font-mono">
              Domain: partner.helzerx.cyou
            </span>
          </div>

          {/* Standard 10 Reward Tier Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            {standardTiers.map((tier) => (
              <div
                key={tier.id}
                className="group rounded-2xl border border-white/10 bg-white/[0.04] backdrop-blur-md p-5 flex flex-col justify-between hover:border-[#9EE855]/45 hover:bg-white/[0.06] transition-colors"
              >
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-[#9EA4A0] font-medium">{tier.badge_label}</span>
                    <span className="text-[#9EE855] font-semibold">Open</span>
                  </div>

                  <div>
                    <p className="font-mono text-3xl font-extrabold text-white tabular-nums">
                      {tier.reward_ram_gb}GB
                    </p>
                    <p className="text-xs font-semibold text-[#9EE855] mt-0.5">
                      Free Server Hosting
                    </p>
                  </div>

                  <div className="pt-3 border-t border-white/10 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#8D938F]">Required Views</span>
                      <strong className="font-mono text-white tabular-nums">
                        {tier.views_label}
                      </strong>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#8D938F]">Deadline</span>
                      <strong className="font-mono text-white tabular-nums">
                        {tier.min_deadline_days === tier.max_deadline_days
                          ? `${tier.max_deadline_days} Days`
                          : `${tier.min_deadline_days} – ${tier.max_deadline_days} Days`}
                      </strong>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#8D938F]">Status</span>
                      <span className="text-emerald-300 font-medium">Available</span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => openApplyForTier(tier)}
                  className="mt-5 w-full py-2.5 rounded-full border border-white/15 bg-white/[0.04] text-white text-xs font-semibold group-hover:bg-[#9EE855] group-hover:text-[#0D0F0E] group-hover:border-[#9EE855] transition-colors"
                >
                  Apply Now
                </button>
              </div>
            ))}
          </div>

          {/* Flagship Highest Reward Card: 48GB Server */}
          {flagshipTier && (
            <div className="relative rounded-[24px] border border-[#9EE855]/45 bg-gradient-to-br from-[#192616] via-[#121914] to-[#0D100E] p-7 sm:p-10 shadow-[0_24px_70px_rgba(158,232,85,0.12)] overflow-hidden">
              <div className="relative grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
                <div className="lg:col-span-7 space-y-4">
                  <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#9EE855]">
                    <Award className="w-4 h-4" />
                    <span>Highest Reward Tier · Flagship Allocation</span>
                  </div>
                  <h3 className="font-display-condensed text-4xl sm:text-5xl font-extrabold uppercase text-white leading-[0.95]">
                    {flagshipTier.reward_ram_gb}GB Dedicated Server{' '}
                    <span className="text-[#9EE855]">Cluster</span>
                  </h3>
                  <p className="text-sm sm:text-base text-[#C9D1CC] max-w-2xl leading-relaxed">
                    Designed for flagship creator launches, full-length infrastructure reviews, and high-reach tech channels achieving 50,000 to 60,000 verified views within 20 days.
                  </p>
                </div>

                <div className="lg:col-span-5 rounded-2xl border border-[#9EE855]/30 bg-[#0B0D0C]/80 backdrop-blur-md p-6 space-y-4">
                  <div className="grid grid-cols-2 gap-4 text-xs">
                    <div>
                      <span className="text-[#8D938F] block">Required YouTube Views</span>
                      <strong className="font-mono text-lg text-white tabular-nums">
                        {flagshipTier.views_label}
                      </strong>
                    </div>
                    <div>
                      <span className="text-[#8D938F] block">Reward Server RAM</span>
                      <strong className="font-mono text-lg text-[#9EE855] tabular-nums">
                        {flagshipTier.reward_ram_gb}GB Server
                      </strong>
                    </div>
                    <div>
                      <span className="text-[#8D938F] block">Completion Deadline</span>
                      <strong className="font-mono text-base text-white tabular-nums">
                        {flagshipTier.max_deadline_days} Days Max
                      </strong>
                    </div>
                    <div>
                      <span className="text-[#8D938F] block">Campaign Status</span>
                      <strong className="text-base text-emerald-300">Open · Priority</strong>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => openApplyForTier(flagshipTier)}
                    className="w-full py-3.5 rounded-full bg-[#9EE855] text-[#0D0F0E] text-sm font-bold hover:bg-[#8FDD42] transition-colors inline-flex items-center justify-center gap-2"
                  >
                    <span>Apply for 48GB Flagship Tier</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* SECTION 2: CAMPAIGN DEADLINES & PROPORTIONAL SCHEDULE */}
      <section className="py-16 lg:py-20 border-b border-white/10 bg-[#0F1210]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-5 space-y-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#9EE855]">
                Campaign Deadlines
              </p>
              <h2 className="text-3xl font-bold text-white">
                Proportional milestones with{' '}
                <span className="text-[#9EE855]">fair activation timing.</span>
              </h2>
              <p className="text-sm text-[#A7ADA9] leading-relaxed">
                Deadlines only begin counting down from the exact moment an administrator approves and activates your campaign. Targets selected between milestone benchmarks are calculated proportionally and rounded up to the next whole day (for example, 3,000 Views = 11 Days).
              </p>
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 space-y-2 text-xs text-[#C4C9C6]">
                <p className="font-semibold text-white">How Verification & Claims Work</p>
                <p>1. Submit your YouTube video URL & target tier.</p>
                <p>2. Admin approves & starts your deadline clock.</p>
                <p>3. Submit view count proof & request completion verification.</p>
                <p>4. Claim your approved server directly via HelzerX provisioning.</p>
              </div>
            </div>

            <div className="lg:col-span-7 rounded-2xl border border-white/10 bg-white/[0.04] overflow-hidden">
              <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between">
                <h3 className="text-sm font-bold text-white">Official View Target Deadlines</h3>
                <span className="text-xs font-mono text-[#9EE855]">9 Core Milestones</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-white/10">
                {[0, 3, 6].map((offset) => (
                  <div key={offset} className="divide-y divide-white/10">
                    {milestones.slice(offset, offset + 3).map((m) => (
                      <div
                        key={m.views}
                        className="px-5 py-4 flex items-center justify-between text-xs"
                      >
                        <span className="font-mono text-[#C4C9C6] tabular-nums">
                          {m.views.toLocaleString()} Views
                        </span>
                        <strong className="font-mono text-sm text-[#9EE855] tabular-nums">
                          {m.days} Days
                        </strong>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 3: CREATOR DASHBOARD */}
      <section id="creator-dashboard" className="py-16 lg:py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-[#9EE855]">
                Creator Dashboard
              </p>
              <h2 className="mt-1.5 text-3xl font-bold text-white">
                Track active promotions &amp;{' '}
                <span className="text-[#9EE855]">claim server rewards.</span>
              </h2>
            </div>
            {user && (
              <Link
                to="/portal/youtube"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#9EE855] hover:underline whitespace-nowrap"
              >
                <span>Open in Partner Portal Workspace</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            )}
          </div>

          {!user ? (
            <div className="rounded-2xl border border-white/10 bg-white/[0.04] backdrop-blur-md p-8 sm:p-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
              <div className="space-y-2 max-w-2xl">
                <h3 className="text-xl font-bold text-white">
                  Sign in to access your live Creator Dashboard
                </h3>
                <p className="text-sm text-[#A7ADA9] leading-relaxed">
                  Track your active campaigns, monitor remaining views and days, upload YouTube analytics proof for verification, and claim approved hosting servers.
                </p>
              </div>
              <div className="flex flex-wrap gap-3 shrink-0">
                <Link
                  to="/login"
                  className="px-5 py-2.5 rounded-full bg-[#9EE855] text-[#0D0F0E] text-xs font-semibold hover:bg-[#8FDD42] whitespace-nowrap"
                >
                  Partner Sign In
                </Link>
                <Link
                  to="/register"
                  className="px-5 py-2.5 rounded-full border border-white/20 text-white text-xs font-semibold hover:bg-white/10 whitespace-nowrap"
                >
                  Register Creator Account
                </Link>
              </div>
            </div>
          ) : (
            <CreatorYoutubeDashboard
              dashboard={dashboard}
              loading={dashboardLoading}
              onOpenApply={() => openApplyForTier(effectiveTiers[0])}
              onRefresh={loadDashboard}
              variant="dark"
            />
          )}
        </div>
      </section>

      <YoutubeApplicationModal
        isOpen={applyModalOpen}
        onClose={() => setApplyModalOpen(false)}
        tiers={effectiveTiers}
        initialTierId={applyTierId}
        initialTargetViews={applyTargetViews}
        onSuccess={async (res) => {
          setSubmitBanner(res);
          await loadDashboard();
        }}
      />
    </div>
  );
}

export function PartnerYoutubeWorkspaceView() {
  const { apiFetch } = useApp();
  const [tiers, setTiers] = useState<YoutubeRewardTier[]>([]);
  const [dashboard, setDashboard] = useState<YoutubeDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [applyOpen, setApplyOpen] = useState(false);
  const [banner, setBanner] = useState<{ referenceCode: string; message: string } | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [progRes, dashRes] = await Promise.all([
        fetch('/api/youtube/program').then((r) => r.json() as Promise<ProgramBootstrapResponse>),
        apiFetch<YoutubeDashboardData>('/api/youtube/dashboard'),
      ]);
      setTiers(progRes.tiers || []);
      setDashboard(dashRes);
    } catch (err) {
      console.error('Failed to load partner YouTube workspace:', err);
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  return (
    <div className="space-y-6">
      <div className="rounded-2xl bg-[#0D0F0E] text-white p-6 sm:p-7 flex flex-col md:flex-row md:items-center justify-between gap-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#9EE855]">
            YouTube Promotion Program
          </p>
          <h2 className="mt-1 text-2xl font-bold">Creator Promotion &amp; Server Rewards</h2>
          <p className="mt-1 text-xs sm:text-sm text-[#A7ADA9]">
            Submit YouTube promotional videos, track administrator-verified view counts, and claim 8GB–48GB servers.
          </p>
        </div>
        <div className="flex flex-wrap gap-3 shrink-0">
          <Link
            to="/youtube-program"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-white/20 text-xs font-semibold text-white hover:bg-white/10 whitespace-nowrap"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>View All 11 Tiers</span>
          </Link>
          <button
            type="button"
            onClick={() => setApplyOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#9EE855] text-[#0D0F0E] text-xs font-semibold hover:bg-[#8FDD42] whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Apply for Campaign</span>
          </button>
        </div>
      </div>

      {banner && (
        <div className="p-4 rounded-2xl bg-[#E9FAD6] border border-[#C5E8A1] text-[#1D5610] text-xs flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              <strong>{banner.referenceCode}:</strong> {banner.message}
            </span>
          </div>
          <button type="button" onClick={() => setBanner(null)} className="underline font-semibold">
            Dismiss
          </button>
        </div>
      )}

      <CreatorYoutubeDashboard
        dashboard={dashboard}
        loading={loading}
        onOpenApply={() => setApplyOpen(true)}
        onRefresh={loadAll}
        variant="light"
      />

      <YoutubeApplicationModal
        isOpen={applyOpen}
        onClose={() => setApplyOpen(false)}
        tiers={tiers}
        onSuccess={async (res) => {
          setBanner(res);
          await loadAll();
        }}
      />
    </div>
  );
}
