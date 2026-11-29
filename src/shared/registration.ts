export const ACCOUNT_TYPES = [
  'Individual',
  'Content Creator',
  'Business',
  'Organization',
  'Developer',
  'Community Owner',
] as const;

export type AccountType = (typeof ACCOUNT_TYPES)[number];

export const PREFERRED_CONTACT_METHODS = [
  'Email',
  'Phone',
  'Discord',
  'WhatsApp',
] as const;

export const PREFERRED_LANGUAGES = [
  'English',
  'Sinhala',
  'Tamil',
  'Hindi',
  'Spanish',
  'French',
  'German',
  'Arabic',
  'Japanese',
  'Other',
] as const;

export const PARTNERSHIP_INTERESTS = [
  'YouTube Promotion Program',
  'Strategic Partnership',
  'Technology & Cloud Hosting',
  'Community & Gaming Partnership',
  'Affiliate & Creator Partnership',
  'Marketing & Media Partnership',
  'Developer & API Integration',
  'Sponsorship & Events',
  'Custom Partnership',
] as const;

export const HEARD_FROM_OPTIONS = [
  'YouTube',
  'Discord Community',
  'Google / Search Engine',
  'Partner or Friend Referral',
  'TikTok / Instagram / Facebook',
  'Tech Community / Forum',
  'Event or Sponsorship',
  'Other',
] as const;

export const MINIMUM_REGISTRATION_AGE = 16;

export function validateMinimumAge(
  dateOfBirth: string,
  minAge = MINIMUM_REGISTRATION_AGE
): { valid: boolean; age?: number; error?: string } {
  const trimmed = dateOfBirth.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) {
    return { valid: false, error: 'Please enter a valid Date of Birth (YYYY-MM-DD).' };
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (year < 1900 || month < 1 || month > 12 || day < 1 || day > 31) {
    return { valid: false, error: 'Please enter a valid Date of Birth.' };
  }

  const checkDate = new Date(Date.UTC(year, month - 1, day));
  if (
    checkDate.getUTCFullYear() !== year ||
    checkDate.getUTCMonth() !== month - 1 ||
    checkDate.getUTCDate() !== day
  ) {
    return { valid: false, error: 'Please enter a valid calendar Date of Birth.' };
  }

  const now = new Date();
  const todayYear = now.getFullYear();
  const todayMonth = now.getMonth() + 1;
  const todayDay = now.getDate();

  if (
    year > todayYear ||
    (year === todayYear && month > todayMonth) ||
    (year === todayYear && month === todayMonth && day > todayDay)
  ) {
    return { valid: false, error: 'Date of Birth cannot be in the future.' };
  }

  let age = todayYear - year;
  if (todayMonth < month || (todayMonth === month && todayDay < day)) {
    age -= 1;
  }

  if (age < minAge) {
    return {
      valid: false,
      age,
      error: `You must be at least ${minAge} years old to register an account.`,
    };
  }

  return { valid: true, age };
}

export function getMaxDobForMinAge(minAge = MINIMUM_REGISTRATION_AGE): string {
  const now = new Date();
  const year = now.getFullYear() - minAge;
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isValidOptionalHttpUrl(rawUrl: string | undefined | null, allowedDomains?: string[]): boolean {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return true;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false;
    }
    const hostname = parsed.hostname.toLowerCase();
    if (!hostname.includes('.')) {
      return false;
    }
    if (allowedDomains && allowedDomains.length > 0) {
      return allowedDomains.some(
        (domain) => hostname === domain || hostname.endsWith(`.${domain}`)
      );
    }
    return true;
  } catch {
    return false;
  }
}
