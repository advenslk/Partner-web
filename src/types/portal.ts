export type UserRole =
  | 'SUPER_ADMIN'
  | 'ADMIN'
  | 'PARTNERSHIP_MANAGER'
  | 'REVIEWER'
  | 'PARTNER';

export interface UserRegistrationProfile {
  displayName: string;
  accountType: string;
  country: string;
  phoneNumber: string;
  discordUsername: string | null;
  dateOfBirth: string;
  websiteUrl: string | null;
  youtubeChannelUrl: string | null;
  discordServerUrl: string | null;
  tiktokProfileUrl: string | null;
  instagramProfileUrl: string | null;
  facebookPageUrl: string | null;
  preferredContactMethod: string;
  preferredLanguage: string;
  partnershipInterest: string;
  heardFrom: string;
  referralCode: string | null;
}

export interface SessionUser {
  id: string;
  email: string;
  username?: string | null;
  fullName: string;
  role: UserRole;
  emailVerified: boolean;
  status: string;
  notifications: {
    email: boolean;
    statusUpdates: boolean;
    messages: boolean;
  };
  profile?: UserRegistrationProfile | null;
  createdAt: string;
}

export interface DivisionItem {
  id: string;
  code: string;
  name: string;
  subtitle: string;
  description: string;
  services: string[];
  image: string;
  recommendedPartnership: string;
}

export interface PartnershipTypeItem {
  id: string;
  slug: string;
  code: string;
  name: string;
  shortDescription: string;
  overview: string;
  objectives: string[];
  benefits: string[];
  expectations: string[];
  eligibility: string[];
  examples: string[];
  conditions: string[];
  comparison: Record<string, 'Available' | 'Optional' | 'Negotiable' | 'Not Included'>;
}

export interface BenefitItem {
  id: string;
  category: 'TECHNOLOGY' | 'MARKETING' | 'BUSINESS' | 'COMMUNITY';
  title: string;
  description: string;
  availability_tier: 'CONFIRMED' | 'POTENTIAL' | 'NEGOTIABLE';
}

export interface RequirementItem {
  id: string;
  title: string;
  description: string;
  category: string;
  is_mandatory: number;
}

export interface FaqItem {
  id: string;
  category: string;
  question: string;
  answer: string;
}

export interface DirectoryPartner {
  id: string;
  name: string;
  organization_type: string;
  country: string;
  website: string | null;
  description: string;
  logo_url: string | null;
  public_category: string | null;
  collaboration_summary: string | null;
}

export interface CaseStudyTemplate {
  id: string;
  isTemplate?: boolean;
  category: string;
  title: string;
  summary: string;
  challenge: string;
  solution: string;
  outcome: string;
  image: string;
}

export interface LegalSubsection {
  number: string;
  title: string;
  paragraphs: string[];
  bullets?: string[];
}

export interface LegalSection {
  id: string;
  number: string;
  title: string;
  paragraphs: string[];
  bullets?: string[];
  subsections?: LegalSubsection[];
}

export interface LegalDoc {
  key: string;
  slug: string;
  tabLabel: string;
  title: string;
  subtitle: string;
  version: string;
  status: 'DRAFT' | 'PUBLISHED';
  isDraft: boolean;
  legalReviewNotice: string;
  publishedAt: string | null;
  lastUpdatedAt: string;
  sections: LegalSection[];
}

export interface BootstrapData {
  content: {
    hero: {
      brandLabel: string;
      kicker: string;
      headlinePrefix: string;
      headlineAccent: string;
      description: string;
      primaryCta: string;
      secondaryCta: string;
    };
    about: {
      overview: string;
      vision: string;
      mission: string;
      businessFocus: string;
      approach: string;
      futureDirection: string;
      note: string;
    };
    divisions: DivisionItem[];
    announcements: {
      enabled: boolean;
      title: string;
      summary: string;
    };
    contact: {
      email: string;
      supportEmail: string;
      headquarters: string;
      responseWindow: string;
      officeHours: string;
    };
    case_studies: CaseStudyTemplate[];
  };
  legal: Record<string, LegalDoc>;
  partnershipTypes: PartnershipTypeItem[];
  benefits: BenefitItem[];
  requirements: RequirementItem[];
  faqs: FaqItem[];
  directory: DirectoryPartner[];
  settings: {
    portalName: string;
    applicationsOpen: boolean;
  };
}

export interface YoutubeRewardTier {
  id: string;
  slug: string;
  name: string;
  views_label: string;
  min_views: number;
  max_views: number;
  reward_ram_gb: number;
  min_deadline_days: number;
  max_deadline_days: number;
  badge_label: string;
  is_flagship: number;
  sort_order: number;
}

export interface YoutubeCampaign {
  id: string;
  reference_code: string;
  user_id: string;
  organization_id: string | null;
  organization_name?: string | null;
  creator_name?: string;
  creator_email?: string;
  tier_id: string;
  tier_name: string;
  tier_slug?: string;
  tier_views_label: string;
  tier_badge_label?: string;
  tier_is_flagship?: number;
  youtube_video_url: string;
  youtube_video_id: string;
  youtube_channel_url: string;
  promotion_description: string;
  required_views: number;
  reward_ram_gb: number;
  deadline_days: number;
  status: string;
  reported_views: number;
  verified_views: number;
  started_at: string | null;
  expires_at: string | null;
  completed_at: string | null;
  admin_note: string | null;
  suspension_reason: string | null;
  created_at: string;
  updated_at: string;
  claim_id?: string | null;
  claim_status?: string | null;
  claim_preferred_region?: string | null;
  claim_server_purpose?: string | null;
  assigned_server_name?: string | null;
  assigned_server_node?: string | null;
  assigned_server_specs?: string | null;
  provisioning_url?: string | null;
  claim_admin_note?: string | null;
  claim_approved_at?: string | null;
  claim_delivered_at?: string | null;
  pending_verifications_count?: number;
}

export interface YoutubeViewVerification {
  id: string;
  campaign_id: string;
  reference_code?: string;
  youtube_video_url: string;
  submitted_views: number;
  api_fetched_views: number | null;
  verified_views: number | null;
  proof_url: string | null;
  proof_document_id: string | null;
  proof_filename?: string | null;
  creator_note: string | null;
  request_completion: number;
  status: 'Pending' | 'Verified' | 'Rejected';
  verifier_name?: string | null;
  admin_note: string | null;
  verified_at: string | null;
  created_at: string;
}

export interface YoutubeProgressEvent {
  id: string;
  campaign_id: string;
  reference_code?: string;
  actor_name?: string | null;
  event_type: string;
  reported_views: number | null;
  verified_views: number | null;
  note: string | null;
  created_at: string;
}

export interface YoutubeRewardClaim {
  id: string;
  campaign_id: string;
  reference_code?: string;
  reward_ram_gb: number;
  preferred_region: string | null;
  server_purpose: string | null;
  status: 'Pending' | 'Approved' | 'Delivered' | 'Rejected';
  assigned_server_name: string | null;
  assigned_server_node: string | null;
  assigned_server_specs: string | null;
  provisioning_url: string | null;
  admin_note: string | null;
  reviewer_name?: string | null;
  approved_at: string | null;
  delivered_at: string | null;
  created_at: string;
}

export interface YoutubeDashboardData {
  summary: {
    totalActiveCampaigns: number;
    completedCampaigns: number;
    totalViewsEarned: number;
    totalRamRewardsEarned: number;
    totalCampaigns: number;
  };
  campaigns: YoutubeCampaign[];
  verifications: YoutubeViewVerification[];
  progressHistory: YoutubeProgressEvent[];
  claims: YoutubeRewardClaim[];
}

