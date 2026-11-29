import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Eye, EyeOff, KeyRound, MailCheck } from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  ACCOUNT_TYPES,
  HEARD_FROM_OPTIONS,
  PARTNERSHIP_INTERESTS,
  PREFERRED_CONTACT_METHODS,
  PREFERRED_LANGUAGES,
  getMaxDobForMinAge,
  isValidOptionalHttpUrl,
  validateMinimumAge,
  type AccountType,
} from '../shared/registration';

export function LoginPage() {
  const { apiFetch, refreshSession } = useApp();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await apiFetch<{ user: { role: string } }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      await refreshSession();
      if (['SUPER_ADMIN', 'ADMIN', 'PARTNERSHIP_MANAGER', 'REVIEWER'].includes(res.user.role)) {
        navigate('/admin');
      } else {
        navigate('/portal');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="py-16 lg:py-24 bg-[#F7F8F7] min-h-[75vh] flex items-center">
      <div className="max-w-md w-full mx-auto px-4">
        <div className="rounded-3xl border border-[#E6E8E6] bg-white p-8 space-y-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#2B7A19]">
              HelzerX Portal Access
            </p>
            <h1 className="mt-1.5 text-2xl font-bold text-[#111312]">Partner & Staff Sign In</h1>
            <p className="mt-1 text-xs text-[#5A605C]">
              Access your partnership application timeline, messages, and agreements.
            </p>
          </div>

          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-red-50 text-red-700 text-xs font-medium">
              {errorMsg}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold mb-1.5">Email Address</label>
              <input
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#D4D8D5] text-sm"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold">Password</label>
                <Link to="/forgot-password" className="text-xs font-medium text-[#2B7A19] hover:underline">
                  Forgot Password?
                </Link>
              </div>
              <input
                required
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#D4D8D5] text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-full bg-[#0D0F0E] text-white text-sm font-semibold hover:bg-[#222624] disabled:opacity-50"
            >
              <span>{loading ? 'Signing In...' : 'Sign In'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          <div className="pt-4 border-t border-[#ECEEEC] text-xs text-[#5A605C] flex items-center justify-between">
            <span>New partner organization?</span>
            <Link to="/register" className="font-semibold text-[#111312] hover:text-[#2B7A19]">
              Create Partner Account →
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

const inputClass =
  'w-full px-3.5 py-2.5 rounded-xl border border-[#D4D8D5] bg-white text-sm text-[#111312] placeholder:text-[#8E9691] focus:outline-none focus:border-[#0D0F0E] transition-colors';

export function RegisterPage() {
  const { apiFetch, refreshSession } = useApp();
  const navigate = useNavigate();
  const maxDob = useMemo(() => getMaxDobForMinAge(16), []);

  const [form, setForm] = useState({
    fullName: '',
    displayName: '',
    username: '',
    email: '',
    password: '',
    confirmPassword: '',
    country: '',
    phoneNumber: '',
    discordUsername: '',
    dateOfBirth: '',
    accountType: 'Individual' as AccountType,
    organizationName: '',
    websiteUrl: '',
    youtubeChannelUrl: '',
    discordServerUrl: '',
    tiktokProfileUrl: '',
    instagramProfileUrl: '',
    facebookPageUrl: '',
    preferredContactMethod: 'Email',
    preferredLanguage: 'English',
    partnershipInterest: 'YouTube Promotion Program',
    heardFrom: 'YouTube',
    referralCode: '',
  });
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [verifyHint, setVerifyHint] = useState<string | null>(null);

  const dobValidation = useMemo(() => {
    if (!form.dateOfBirth) return null;
    return validateMinimumAge(form.dateOfBirth, 16);
  }, [form.dateOfBirth]);

  const passwordMismatch =
    form.confirmPassword.length > 0 && form.password !== form.confirmPassword;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (form.password !== form.confirmPassword) {
      setErrorMsg('Password and Confirm Password do not match.');
      return;
    }

    const ageCheck = validateMinimumAge(form.dateOfBirth, 16);
    if (!ageCheck.valid) {
      setErrorMsg(ageCheck.error || 'You must be at least 16 years old to register.');
      return;
    }

    if (!isValidOptionalHttpUrl(form.websiteUrl)) {
      setErrorMsg('Website URL must start with http:// or https:// and include a valid domain.');
      return;
    }
    if (!isValidOptionalHttpUrl(form.youtubeChannelUrl, ['youtube.com', 'youtu.be'])) {
      setErrorMsg('YouTube Channel URL must be a valid youtube.com or youtu.be URL.');
      return;
    }
    if (!isValidOptionalHttpUrl(form.discordServerUrl, ['discord.gg', 'discord.com', 'discordapp.com'])) {
      setErrorMsg('Discord Server URL must be a valid discord.gg or discord.com URL.');
      return;
    }
    if (!isValidOptionalHttpUrl(form.tiktokProfileUrl, ['tiktok.com'])) {
      setErrorMsg('TikTok Profile URL must be a valid tiktok.com URL.');
      return;
    }
    if (!isValidOptionalHttpUrl(form.instagramProfileUrl, ['instagram.com'])) {
      setErrorMsg('Instagram Profile URL must be a valid instagram.com URL.');
      return;
    }
    if (!isValidOptionalHttpUrl(form.facebookPageUrl, ['facebook.com', 'fb.com'])) {
      setErrorMsg('Facebook Page URL must be a valid facebook.com or fb.com URL.');
      return;
    }

    if (!termsAccepted) {
      setErrorMsg('You must agree to the Terms & Conditions to create an account.');
      return;
    }
    if (!privacyAccepted) {
      setErrorMsg('You must agree to the Privacy Policy to create an account.');
      return;
    }

    setLoading(true);
    try {
      const res = await apiFetch<{ verificationPreviewHint?: string }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          termsAccepted,
          privacyAccepted,
        }),
      });
      await refreshSession();
      if (res.verificationPreviewHint) {
        setVerifyHint(res.verificationPreviewHint);
      } else {
        navigate('/portal');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="py-12 lg:py-16 bg-[#F7F8F7] min-h-[80vh]">
      <div className="max-w-3xl w-full mx-auto px-4">
        <div className="rounded-3xl border border-[#E6E8E6] bg-white p-6 sm:p-8 lg:p-10 space-y-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#2B7A19]">
              Partner Registration
            </p>
            <h1 className="mt-1.5 text-2xl sm:text-3xl font-bold text-[#111312]">
              Create HelzerX Partner Account
            </h1>
            <p className="mt-1.5 text-xs sm:text-sm text-[#5A605C]">
              Register your partner, creator, or organization profile to apply for partnerships, join the YouTube Promotion Program, and manage agreements.
            </p>
          </div>

          {verifyHint ? (
            <div className="p-5 rounded-2xl bg-[#E9FAD6] border border-[#C8DFB4] space-y-3 text-sm text-[#1D5610]">
              <div className="flex items-center gap-2 font-bold">
                <CheckCircle2 className="w-5 h-5" />
                <span>Account Created — Verification Token Issued</span>
              </div>
              <p className="text-xs">
                SMTP is currently using the internal outbox. Use this verification token on the verification screen:
              </p>
              <p className="font-mono text-xs bg-white px-3 py-2 rounded-lg border border-[#C8DFB4] break-all">
                {verifyHint}
              </p>
              <div className="flex flex-wrap gap-3 pt-1">
                <Link
                  to={`/verify-email?email=${encodeURIComponent(form.email)}&token=${encodeURIComponent(verifyHint)}`}
                  className="px-4 py-2 rounded-full bg-[#0D0F0E] text-white text-xs font-semibold"
                >
                  Verify Email Now
                </Link>
                <Link to="/portal" className="px-4 py-2 rounded-full border border-[#1D5610] text-xs font-semibold">
                  Open Portal
                </Link>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-6">
              {errorMsg && (
                <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium">
                  {errorMsg}
                </div>
              )}

              {/* Section 1: Account & Identity */}
              <div className="space-y-4">
                <div>
                  <h2 className="text-sm font-bold text-[#111312]">1. Account & Identity</h2>
                  <p className="text-xs text-[#6E7570]">
                    Core credentials and identity details. Applicants must be at least 16 years old.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">Full Name *</label>
                    <input
                      required
                      value={form.fullName}
                      onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                      placeholder="e.g. Kasun Perera"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">Display Name *</label>
                    <input
                      required
                      value={form.displayName}
                      onChange={(e) => setForm({ ...form, displayName: e.target.value })}
                      placeholder="Public creator or organization name"
                      className={inputClass}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">Username *</label>
                    <input
                      required
                      minLength={3}
                      maxLength={30}
                      pattern="[a-zA-Z0-9_.\-]+"
                      value={form.username}
                      onChange={(e) => setForm({ ...form, username: e.target.value.replace(/\s+/g, '') })}
                      placeholder="e.g. helzerx_creator"
                      className={inputClass}
                    />
                    <p className="mt-1 text-[11px] text-[#6E7570]">
                      3–30 characters: letters, numbers, underscores, dots, or hyphens.
                    </p>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">Email Address *</label>
                    <input
                      required
                      type="email"
                      value={form.email}
                      onChange={(e) => setForm({ ...form, email: e.target.value })}
                      placeholder="you@domain.com"
                      className={inputClass}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">Date of Birth (Minimum age 16) *</label>
                    <input
                      required
                      type="date"
                      max={maxDob}
                      min="1900-01-01"
                      value={form.dateOfBirth}
                      onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })}
                      className={inputClass}
                    />
                    {dobValidation && !dobValidation.valid ? (
                      <p className="mt-1 text-[11px] font-medium text-red-600">{dobValidation.error}</p>
                    ) : (
                      <p className="mt-1 text-[11px] text-[#6E7570]">
                        You must be at least 16 years old to register.
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">Account Type *</label>
                    <select
                      required
                      value={form.accountType}
                      onChange={(e) => setForm({ ...form, accountType: e.target.value as AccountType })}
                      className={inputClass}
                    >
                      {ACCOUNT_TYPES.map((type) => (
                        <option key={type} value={type}>
                          {type}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {(form.accountType === 'Business' || form.accountType === 'Organization') && (
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">
                      Registered Organization / Company Name (Optional)
                    </label>
                    <input
                      value={form.organizationName}
                      onChange={(e) => setForm({ ...form, organizationName: e.target.value })}
                      placeholder="Defaults to Display Name if left blank"
                      className={inputClass}
                    />
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">Password (min 8 chars) *</label>
                    <div className="relative">
                      <input
                        required
                        type={showPassword ? 'text' : 'password'}
                        minLength={8}
                        value={form.password}
                        onChange={(e) => setForm({ ...form, password: e.target.value })}
                        placeholder="Create a strong password"
                        className={`${inputClass} pr-10`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute inset-y-0 right-0 px-3 flex items-center text-[#6E7570] hover:text-[#111312]"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">Confirm Password *</label>
                    <div className="relative">
                      <input
                        required
                        type={showConfirmPassword ? 'text' : 'password'}
                        minLength={8}
                        value={form.confirmPassword}
                        onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })}
                        placeholder="Re-enter your password"
                        className={`${inputClass} pr-10`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword((prev) => !prev)}
                        aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                        className="absolute inset-y-0 right-0 px-3 flex items-center text-[#6E7570] hover:text-[#111312]"
                      >
                        {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    {passwordMismatch && (
                      <p className="mt-1 text-[11px] font-medium text-red-600">Passwords do not match.</p>
                    )}
                  </div>
                </div>
              </div>

              {/* Section 2: Contact & Regional Details */}
              <div className="pt-5 border-t border-[#ECEEEC] space-y-4">
                <div>
                  <h2 className="text-sm font-bold text-[#111312]">2. Contact & Communication</h2>
                  <p className="text-xs text-[#6E7570]">
                    Location and preferred communication channels for partner onboarding.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">Country *</label>
                    <input
                      required
                      value={form.country}
                      onChange={(e) => setForm({ ...form, country: e.target.value })}
                      placeholder="e.g. Sri Lanka, United States, Singapore"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">Phone Number *</label>
                    <input
                      required
                      type="tel"
                      value={form.phoneNumber}
                      onChange={(e) => setForm({ ...form, phoneNumber: e.target.value })}
                      placeholder="+94 77 123 4567"
                      className={inputClass}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">Discord Username (Optional)</label>
                    <input
                      value={form.discordUsername}
                      onChange={(e) => setForm({ ...form, discordUsername: e.target.value })}
                      placeholder="username or @handle"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">Preferred Contact Method *</label>
                    <select
                      required
                      value={form.preferredContactMethod}
                      onChange={(e) => setForm({ ...form, preferredContactMethod: e.target.value })}
                      className={inputClass}
                    >
                      {PREFERRED_CONTACT_METHODS.map((method) => (
                        <option key={method} value={method}>
                          {method}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">Preferred Language *</label>
                    <select
                      required
                      value={form.preferredLanguage}
                      onChange={(e) => setForm({ ...form, preferredLanguage: e.target.value })}
                      className={inputClass}
                    >
                      {PREFERRED_LANGUAGES.map((lang) => (
                        <option key={lang} value={lang}>
                          {lang}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Section 3: Online Presence & Channels */}
              <div className="pt-5 border-t border-[#ECEEEC] space-y-4">
                <div>
                  <h2 className="text-sm font-bold text-[#111312]">3. Online Channels & Social Links (Optional)</h2>
                  <p className="text-xs text-[#6E7570]">
                    Add any active website, creator channel, or community links relevant to your partnership.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">Website URL (Optional)</label>
                    <input
                      type="url"
                      value={form.websiteUrl}
                      onChange={(e) => setForm({ ...form, websiteUrl: e.target.value })}
                      placeholder="https://yourwebsite.com"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">YouTube Channel URL (Optional)</label>
                    <input
                      type="url"
                      value={form.youtubeChannelUrl}
                      onChange={(e) => setForm({ ...form, youtubeChannelUrl: e.target.value })}
                      placeholder="https://youtube.com/@yourchannel"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">Discord Server URL (Optional)</label>
                    <input
                      type="url"
                      value={form.discordServerUrl}
                      onChange={(e) => setForm({ ...form, discordServerUrl: e.target.value })}
                      placeholder="https://discord.gg/yourserver"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">TikTok Profile URL (Optional)</label>
                    <input
                      type="url"
                      value={form.tiktokProfileUrl}
                      onChange={(e) => setForm({ ...form, tiktokProfileUrl: e.target.value })}
                      placeholder="https://www.tiktok.com/@username"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">Instagram Profile URL (Optional)</label>
                    <input
                      type="url"
                      value={form.instagramProfileUrl}
                      onChange={(e) => setForm({ ...form, instagramProfileUrl: e.target.value })}
                      placeholder="https://www.instagram.com/username"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">Facebook Page URL (Optional)</label>
                    <input
                      type="url"
                      value={form.facebookPageUrl}
                      onChange={(e) => setForm({ ...form, facebookPageUrl: e.target.value })}
                      placeholder="https://www.facebook.com/yourpage"
                      className={inputClass}
                    />
                  </div>
                </div>
              </div>

              {/* Section 4: Partnership Interest & Referral */}
              <div className="pt-5 border-t border-[#ECEEEC] space-y-4">
                <div>
                  <h2 className="text-sm font-bold text-[#111312]">4. Partnership & Discovery</h2>
                  <p className="text-xs text-[#6E7570]">
                    Help us route your account to the right HelzerX partnership division.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">Partnership Interest *</label>
                    <select
                      required
                      value={form.partnershipInterest}
                      onChange={(e) => setForm({ ...form, partnershipInterest: e.target.value })}
                      className={inputClass}
                    >
                      {PARTNERSHIP_INTERESTS.map((interest) => (
                        <option key={interest} value={interest}>
                          {interest}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">
                      How did you hear about HelzerX? *
                    </label>
                    <select
                      required
                      value={form.heardFrom}
                      onChange={(e) => setForm({ ...form, heardFrom: e.target.value })}
                      className={inputClass}
                    >
                      {HEARD_FROM_OPTIONS.map((source) => (
                        <option key={source} value={source}>
                          {source}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1.5">Referral Code (Optional)</label>
                  <input
                    value={form.referralCode}
                    onChange={(e) => setForm({ ...form, referralCode: e.target.value })}
                    placeholder="Enter partner referral code if available"
                    className={inputClass}
                  />
                </div>
              </div>

              {/* Section 5: Legal Agreements */}
              <div className="pt-5 border-t border-[#ECEEEC] space-y-3">
                <h2 className="text-sm font-bold text-[#111312]">5. Agreements & Compliance</h2>

                <label className="flex items-start gap-2.5 text-xs text-[#4A504C] cursor-pointer">
                  <input
                    type="checkbox"
                    required
                    checked={termsAccepted}
                    onChange={(e) => setTermsAccepted(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-[#0D0F0E]"
                  />
                  <span>
                    I have read and agree to the HelzerX{' '}
                    <Link to="/legal/terms" target="_blank" className="underline font-semibold text-[#111312]">
                      Terms & Conditions
                    </Link>
                    . *
                  </span>
                </label>

                <label className="flex items-start gap-2.5 text-xs text-[#4A504C] cursor-pointer">
                  <input
                    type="checkbox"
                    required
                    checked={privacyAccepted}
                    onChange={(e) => setPrivacyAccepted(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-[#0D0F0E]"
                  />
                  <span>
                    I have read and agree to the HelzerX{' '}
                    <Link to="/legal/privacy" target="_blank" className="underline font-semibold text-[#111312]">
                      Privacy Policy
                    </Link>{' '}
                    governing partner accounts. *
                  </span>
                </label>
              </div>

              <button
                type="submit"
                disabled={loading || Boolean(dobValidation && !dobValidation.valid) || passwordMismatch}
                className="w-full py-3.5 rounded-full bg-[#9EE855] text-[#0D0F0E] text-sm font-semibold hover:bg-[#8FDD42] disabled:opacity-50 transition-colors"
              >
                {loading ? 'Creating Account...' : 'Create Partner Account'}
              </button>
            </form>
          )}

          <div className="pt-4 border-t border-[#ECEEEC] text-xs text-[#5A605C] flex items-center justify-between">
            <span>Already have an account?</span>
            <Link to="/login" className="font-semibold text-[#111312] hover:text-[#2B7A19]">
              Sign In →
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ForgotPasswordPage() {
  const { apiFetch } = useApp();
  const [email, setEmail] = useState('');
  const [token, setToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [stage, setStage] = useState<'request' | 'reset' | 'done'>('request');
  const [hint, setHint] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const handleRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    try {
      const res = await apiFetch<{ message: string; resetPreviewHint?: string }>(
        '/api/auth/forgot-password',
        { method: 'POST', body: JSON.stringify({ email }) }
      );
      setMsg(res.message);
      if (res.resetPreviewHint) setHint(res.resetPreviewHint);
      setStage('reset');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Request failed.');
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ email, token, newPassword }),
      });
      setMsg(res.message);
      setStage('done');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Reset failed.');
    }
  };

  return (
    <div className="py-16 lg:py-24 bg-[#F7F8F7] min-h-[75vh] flex items-center">
      <div className="max-w-md w-full mx-auto px-4">
        <div className="rounded-3xl border border-[#E6E8E6] bg-white p-8 space-y-5">
          <div className="w-10 h-10 rounded-xl bg-[#E9FAD6] text-[#2B7A19] flex items-center justify-center">
            <KeyRound className="w-5 h-5" />
          </div>
          <h1 className="text-2xl font-bold text-[#111312]">Password Recovery</h1>

          {err && <div className="p-3 rounded-xl bg-red-50 text-red-700 text-xs">{err}</div>}
          {msg && <div className="p-3 rounded-xl bg-[#E9FAD6] text-[#1D5610] text-xs">{msg}</div>}
          {hint && (
            <div className="p-3 rounded-xl bg-[#FAFBF9] border border-[#E2E5E2] text-xs">
              <span className="block font-semibold mb-1">Outbox Reset Token:</span>
              <code className="font-mono break-all">{hint}</code>
            </div>
          )}

          {stage === 'request' && (
            <form onSubmit={handleRequest} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold mb-1.5">Account Email</label>
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#D4D8D5] text-sm"
                />
              </div>
              <button
                type="submit"
                className="w-full py-3 rounded-full bg-[#0D0F0E] text-white text-sm font-semibold"
              >
                Send Reset Instructions
              </button>
            </form>
          )}

          {stage === 'reset' && (
            <form onSubmit={handleReset} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold mb-1.5">Reset Token</label>
                <input
                  required
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#D4D8D5] text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5">New Password (8+ chars)</label>
                <input
                  required
                  type="password"
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#D4D8D5] text-sm"
                />
              </div>
              <button
                type="submit"
                className="w-full py-3 rounded-full bg-[#9EE855] text-[#0D0F0E] text-sm font-semibold"
              >
                Reset Password
              </button>
            </form>
          )}

          {stage === 'done' && (
            <Link
              to="/login"
              className="block w-full text-center py-3 rounded-full bg-[#0D0F0E] text-white text-sm font-semibold"
            >
              Return to Sign In
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}

export function VerifyEmailPage() {
  const { apiFetch, refreshSession } = useApp();
  const params = new URLSearchParams(window.location.search);
  const [email, setEmail] = useState(params.get('email') || '');
  const [token, setToken] = useState(params.get('token') || '');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setMsg('');
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/verify-email', {
        method: 'POST',
        body: JSON.stringify({ email, token }),
      });
      await refreshSession();
      setMsg(res.message);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Verification failed.');
    }
  };

  return (
    <div className="py-16 lg:py-24 bg-[#F7F8F7] min-h-[75vh] flex items-center">
      <div className="max-w-md w-full mx-auto px-4">
        <div className="rounded-3xl border border-[#E6E8E6] bg-white p-8 space-y-5">
          <div className="w-10 h-10 rounded-xl bg-[#E9FAD6] text-[#2B7A19] flex items-center justify-center">
            <MailCheck className="w-5 h-5" />
          </div>
          <h1 className="text-2xl font-bold text-[#111312]">Verify Email Address</h1>

          {err && <div className="p-3 rounded-xl bg-red-50 text-red-700 text-xs">{err}</div>}
          {msg && (
            <div className="p-3 rounded-xl bg-[#E9FAD6] text-[#1D5610] text-xs font-medium">
              {msg}
            </div>
          )}

          <form onSubmit={handleVerify} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold mb-1.5">Email Address</label>
              <input
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#D4D8D5] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5">Verification Token</label>
              <input
                required
                value={token}
                onChange={(e) => setToken(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#D4D8D5] text-sm font-mono"
              />
            </div>
            <button
              type="submit"
              className="w-full py-3 rounded-full bg-[#0D0F0E] text-white text-sm font-semibold"
            >
              Confirm Verification
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
