import { type FormEvent, useEffect, useState } from 'react';
import { ArrowLeft, Link2, Mail, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  completeEmailLinkSignIn,
  getAuthErrorMessage,
  refreshEmailVerification,
  resendVerificationEmail,
  sendEmailSignInLink,
  sendResetPassword,
  signInWithEmail,
  signInWithGoogle,
  signUpWithEmail,
} from '../lib/firebase';

export type AuthViewStep = 'CHOOSE' | 'EMAIL_LINK' | 'EMAIL_LINK_CONFIRM' | 'EMAIL' | 'VERIFY';
type EmailTab = 'SIGN_IN' | 'SIGN_UP';

interface AuthModalProps {
  open: boolean;
  initialStep?: AuthViewStep;
  onClose: () => void;
  onAuthenticated: (user: User) => void;
}

export function AuthModal({
  open,
  initialStep = 'CHOOSE',
  onClose,
  onAuthenticated,
}: AuthModalProps) {
  const [step, setStep] = useState<AuthViewStep>(initialStep);
  const [emailTab, setEmailTab] = useState<EmailTab>('SIGN_IN');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [linkSentTo, setLinkSentTo] = useState<string | null>(null);
  const [pendingUser, setPendingUser] = useState<User | null>(null);

  useEffect(() => {
    if (!open) return;
    setStep(initialStep);
    setEmailTab('SIGN_IN');
    setEmail('');
    setPassword('');
    setBusy(false);
    setErrorMsg(null);
    setInfoMsg(
      initialStep === 'EMAIL_LINK_CONFIRM'
        ? 'Confirm the email address you used to request this sign-in link.'
        : null
    );
    setLinkSentTo(null);
    setPendingUser(null);
  }, [open, initialStep]);

  if (!open) return null;

  const handleGoogle = async () => {
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const signedUser = await signInWithGoogle();
      if (signedUser) {
        onAuthenticated(signedUser);
      } else {
        setInfoMsg('Sign-in cancelled. If the popup closed automatically, allow popups or open the app in a new tab.');
      }
    } catch (error) {
      setErrorMsg(getAuthErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const handleSendEmailLink = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    const trimmed = email.trim();
    if (!trimmed) {
      setErrorMsg('Please enter your email address.');
      return;
    }

    setBusy(true);
    try {
      await sendEmailSignInLink(trimmed);
      setLinkSentTo(trimmed);
      setInfoMsg(`Sign-in link sent to ${trimmed}. Check your inbox (and spam folder) and click the link to sign in.`);
    } catch (error) {
      setErrorMsg(getAuthErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmEmailLink = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    const trimmed = email.trim();
    if (!trimmed) {
      setErrorMsg('Please enter your email address.');
      return;
    }

    setBusy(true);
    try {
      const signedUser = await completeEmailLinkSignIn(trimmed);
      window.history.replaceState(null, '', window.location.pathname);
      onAuthenticated(signedUser);
    } catch (error) {
      setErrorMsg(getAuthErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const handleEmailSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    if (!email.trim() || !password) {
      setErrorMsg('Please enter both your email and password.');
      return;
    }

    setBusy(true);
    try {
      if (emailTab === 'SIGN_IN') {
        const signedUser = await signInWithEmail(email, password);
        if (!signedUser.emailVerified) {
          setPendingUser(signedUser);
          setStep('VERIFY');
          setInfoMsg('Please verify your email address to save games to the cloud.');
          return;
        }
        onAuthenticated(signedUser);
      } else {
        const createdUser = await signUpWithEmail(email, password);
        setPendingUser(createdUser);
        setStep('VERIFY');
        setInfoMsg(`Verification email sent to ${createdUser.email}.`);
      }
    } catch (error) {
      setErrorMsg(getAuthErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const handleForgotPassword = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    if (!email.trim()) {
      setErrorMsg('Enter your email address above first.');
      return;
    }
    setBusy(true);
    try {
      await sendResetPassword(email);
      setInfoMsg('Password reset link sent. Check your inbox.');
    } catch (error) {
      setErrorMsg(getAuthErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const handleResendVerification = async () => {
    if (!pendingUser) return;
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      await resendVerificationEmail(pendingUser);
      setInfoMsg('Verification email resent. Check your inbox (and spam folder).');
    } catch (error) {
      setErrorMsg(getAuthErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const handleCheckVerified = async () => {
    if (!pendingUser) return;
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const refreshed = await refreshEmailVerification(pendingUser);
      if (refreshed && refreshed.emailVerified) {
        onAuthenticated(refreshed);
      } else {
        setErrorMsg('Not verified yet. Click the link in your email, then try again.');
      }
    } catch {
      setErrorMsg('Could not check verification status. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="no-print fixed inset-0 z-[55] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <div
        className="w-full max-w-md bg-stage-850 border border-stage-600 rounded-xl p-6 shadow-2xl animate-clue-pop"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-stage-700">
          <div className="flex items-center gap-2">
            {(step === 'EMAIL' || step === 'EMAIL_LINK') && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setStep('CHOOSE');
                  setErrorMsg(null);
                  setInfoMsg(null);
                  setLinkSentTo(null);
                }}
                aria-label="Back to sign-in options"
                className="p-1.5 rounded-lg text-slate-300 hover:bg-stage-800 hover:text-white transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <div>
              <h2 className="font-display-board text-3xl font-bold text-gold-400 leading-none">
                {step === 'VERIFY'
                  ? 'Verify Email'
                  : step === 'EMAIL_LINK'
                  ? 'Email Sign-In Link'
                  : step === 'EMAIL_LINK_CONFIRM'
                  ? 'Complete Sign-In'
                  : 'Sign In'}
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                {step === 'VERIFY'
                  ? 'Confirm your inbox to enable cloud URLs.'
                  : step === 'EMAIL_LINK'
                  ? 'We will email you a one-tap link—no password needed.'
                  : step === 'EMAIL_LINK_CONFIRM'
                  ? 'Confirm your email to finish signing in on this device.'
                  : 'Save your games to permanent short cloud URLs.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Close sign in"
            className="p-1.5 rounded-lg text-slate-300 hover:bg-stage-800 hover:text-white disabled:opacity-40 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Feedback banners */}
        {errorMsg && (
          <p className="mt-4 text-xs text-rose-200 bg-rose-950/60 border border-rose-500/40 rounded-lg px-3.5 py-2.5 leading-relaxed">
            {errorMsg}
          </p>
        )}
        {infoMsg && (
          <p className="mt-4 text-xs text-blue-100 bg-stage-900 border border-stage-600 rounded-lg px-3.5 py-2.5 leading-relaxed">
            {infoMsg}
          </p>
        )}

        {/* Step 1: Choose Google, Email Link, or Email & Password */}
        {step === 'CHOOSE' && (
          <div className="mt-5 flex flex-col gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={handleGoogle}
              className="w-full flex items-center justify-center gap-2.5 px-4 py-3 rounded-lg bg-white text-slate-900 text-sm font-bold hover:bg-slate-100 disabled:opacity-60 transition-colors cursor-pointer"
            >
              <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                />
              </svg>
              Continue with Google
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setStep('EMAIL_LINK');
                setErrorMsg(null);
                setInfoMsg(null);
                setLinkSentTo(null);
              }}
              className="w-full flex items-center justify-center gap-2.5 px-4 py-3 rounded-lg bg-gold-500 text-stage-950 text-sm font-bold hover:bg-gold-400 disabled:opacity-60 transition-colors cursor-pointer"
            >
              <Link2 className="w-4 h-4" />
              Continue with Email Link
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setStep('EMAIL');
                setErrorMsg(null);
                setInfoMsg(null);
              }}
              className="w-full flex items-center justify-center gap-2.5 px-4 py-3 rounded-lg bg-stage-800 border border-stage-600 text-white text-sm font-semibold hover:bg-stage-700 disabled:opacity-60 transition-colors cursor-pointer"
            >
              <Mail className="w-4 h-4 text-gold-400" />
              Email &amp; Password
            </button>
          </div>
        )}

        {/* Step 2A: Passwordless Email Sign-In Link */}
        {step === 'EMAIL_LINK' && (
          <form onSubmit={handleSendEmailLink} className="mt-5 space-y-4">
            <div>
              <label htmlFor="auth-link-email" className="block text-xs font-semibold text-slate-400 mb-1.5">
                Email
              </label>
              <input
                id="auth-link-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoFocus
                className="w-full bg-stage-900 border border-stage-700 rounded-lg px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-gold-500"
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full px-4 py-2.5 rounded-lg bg-gold-500 text-stage-950 text-sm font-bold hover:bg-gold-400 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {busy
                ? 'Sending...'
                : linkSentTo
                ? 'Resend Sign-In Link'
                : 'Send Sign-In Link'}
            </button>
          </form>
        )}

        {/* Step 2B: Confirm Email when link opened on a different device */}
        {step === 'EMAIL_LINK_CONFIRM' && (
          <form onSubmit={handleConfirmEmailLink} className="mt-5 space-y-4">
            <div>
              <label htmlFor="auth-confirm-email" className="block text-xs font-semibold text-slate-400 mb-1.5">
                Your Email Address
              </label>
              <input
                id="auth-confirm-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoFocus
                className="w-full bg-stage-900 border border-stage-700 rounded-lg px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-gold-500"
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full px-4 py-2.5 rounded-lg bg-gold-500 text-stage-950 text-sm font-bold hover:bg-gold-400 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {busy ? 'Signing in...' : 'Finish Sign In'}
            </button>
          </form>
        )}

        {/* Step 2C: Email & Password Form */}
        {step === 'EMAIL' && (
          <form onSubmit={handleEmailSubmit} className="mt-5 space-y-4">
            <div className="flex items-center gap-1 p-1 bg-stage-900 rounded-lg border border-stage-700">
              <button
                type="button"
                onClick={() => {
                  setEmailTab('SIGN_IN');
                  setErrorMsg(null);
                  setInfoMsg(null);
                }}
                className={`flex-1 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  emailTab === 'SIGN_IN'
                    ? 'bg-stage-800 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setEmailTab('SIGN_UP');
                  setErrorMsg(null);
                  setInfoMsg(null);
                }}
                className={`flex-1 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  emailTab === 'SIGN_UP'
                    ? 'bg-stage-800 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Create Account
              </button>
            </div>

            <div>
              <label htmlFor="auth-email" className="block text-xs font-semibold text-slate-400 mb-1.5">
                Email
              </label>
              <input
                id="auth-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full bg-stage-900 border border-stage-700 rounded-lg px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-gold-500"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="auth-password" className="text-xs font-semibold text-slate-400">
                  Password
                </label>
                {emailTab === 'SIGN_IN' && (
                  <button
                    type="button"
                    onClick={handleForgotPassword}
                    className="text-xs text-gold-400 hover:text-gold-300 cursor-pointer"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <input
                id="auth-password"
                type="password"
                autoComplete={emailTab === 'SIGN_IN' ? 'current-password' : 'new-password'}
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={emailTab === 'SIGN_IN' ? 'Enter your password' : 'At least 6 characters'}
                className="w-full bg-stage-900 border border-stage-700 rounded-lg px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-gold-500"
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full px-4 py-2.5 rounded-lg bg-gold-500 text-stage-950 text-sm font-bold hover:bg-gold-400 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {busy
                ? 'Please wait...'
                : emailTab === 'SIGN_IN'
                ? 'Sign In'
                : 'Create Account'}
            </button>
          </form>
        )}

        {/* Step 3: Email Verification Gate */}
        {step === 'VERIFY' && (
          <div className="mt-5 space-y-3">
            <p className="text-sm text-slate-200 leading-relaxed">
              We need to confirm your email before saving games to cloud URLs. Open the verification link sent to{' '}
              <strong className="text-white">{pendingUser?.email}</strong>, then tap below.
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={handleCheckVerified}
              className="w-full px-4 py-2.5 rounded-lg bg-gold-500 text-stage-950 text-sm font-bold hover:bg-gold-400 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {busy ? 'Checking...' : "I've Verified My Email"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleResendVerification}
              className="w-full px-4 py-2 rounded-lg bg-stage-800 border border-stage-600 text-sm font-semibold text-white hover:bg-stage-700 disabled:opacity-60 transition-colors cursor-pointer"
            >
              Resend Verification Email
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
