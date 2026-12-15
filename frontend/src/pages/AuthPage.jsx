import { useEffect, useRef, useState } from 'react';
import { GoogleLogin } from '@react-oauth/google';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import './AuthPage.css';

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';

export default function AuthPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const auth = useAuth();
  const fromState = location.state?.from;
  const requestedPath = typeof fromState === 'string'
    ? fromState
    : fromState && `${fromState.pathname || ''}${fromState.search || ''}${fromState.hash || ''}`;
  const redirectTo = requestedPath?.startsWith('/')
    && !requestedPath.startsWith('//')
    && !['/auth', '/login'].includes(requestedPath)
    ? requestedPath
    : '/terminal';
  const [mode, setMode] = useState(location.state?.mode === 'register' ? 'register' : 'login');
  const [step, setStep] = useState(1);
  const [form, setForm] = useState({ name: '', email: '', password: '', otp: '', newPassword: '' });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [seconds, setSeconds] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [googleButtonWidth, setGoogleButtonWidth] = useState(360);
  const googleWrapRef = useRef(null);

  useEffect(() => {
    if (seconds <= 0) return undefined;
    const timer = window.setTimeout(() => setSeconds((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [seconds]);

  useEffect(() => {
    const container = googleWrapRef.current;
    if (!GOOGLE_CLIENT_ID || !container) return undefined;
    const updateWidth = () => {
      const width = Math.floor(container.getBoundingClientRect().width);
      if (width > 0) setGoogleButtonWidth((current) => current === width ? current : width);
    };
    const observer = new ResizeObserver(updateWidth);
    observer.observe(container);
    updateWidth();
    return () => observer.disconnect();
  }, [mode, step]);

  const update = (event) => {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
  };

  function switchMode(nextMode) {
    setMode(nextMode);
    setStep(1);
    setSeconds(0);
    setError('');
    setNotice('');
    setForm((current) => ({ ...current, otp: '', newPassword: '' }));
  }

  async function submit(event) {
    event.preventDefault();
    setError('');
    setNotice('');
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await auth.login(form.email, form.password);
        navigate(redirectTo, { replace: true });
      } else if (mode === 'register' && step === 1) {
        await auth.sendRegisterOtp(form.name, form.email, form.password);
        setStep(2);
        setSeconds(600);
        setNotice(`A verification code was sent to ${form.email}.`);
      } else if (mode === 'register') {
        await auth.verifyRegisterOtp(form.email, form.otp);
        navigate(redirectTo, { replace: true });
      } else if (step === 1) {
        await auth.sendResetOtp(form.email);
        setStep(2);
        setSeconds(600);
        setNotice(`A password reset code was sent to ${form.email}.`);
      } else {
        await auth.resetPassword(form.email, form.otp, form.newPassword);
        switchMode('login');
        setNotice('Password updated. You can now sign in.');
      }
    } catch (requestError) {
      setError(requestError.message || 'Unable to complete the request. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  async function resendCode() {
    setError('');
    setNotice('');
    setSubmitting(true);
    try {
      if (mode === 'register') {
        await auth.sendRegisterOtp(form.name, form.email, form.password);
        setNotice(`A new verification code was sent to ${form.email}.`);
      } else {
        await auth.sendResetOtp(form.email);
        setNotice(`A new password reset code was sent to ${form.email}.`);
      }
      setForm((current) => ({ ...current, otp: '' }));
      setSeconds(600);
    } catch (requestError) {
      setError(requestError.message || 'Unable to resend the code. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  async function googleSuccess(response) {
    setError('');
    setNotice('');
    setSubmitting(true);
    try {
      await auth.googleAuth({
        idToken: response.credential,
        credential: response.credential,
      });
      navigate(redirectTo, { replace: true });
    } catch (requestError) {
      setError(requestError.message || 'Google sign-in could not be completed.');
    } finally {
      setSubmitting(false);
    }
  }

  const isOtpStep = step === 2 && (mode === 'register' || mode === 'forgot');
  const title = mode === 'login'
    ? 'Welcome back'
    : mode === 'register'
      ? 'Create your account'
      : 'Reset your password';
  const description = mode === 'login'
    ? 'Sign in to continue to your paper trading terminal.'
    : mode === 'register'
      ? 'Create a free account and practice across both markets.'
      : 'We’ll send a one-time code to verify your email.';

  return (
    <main className="auth-page">
      <section className="auth-left">
        <header className="auth-brand-row">
          <Link className="auth-brand" to="/">
            <span className="auth-brand-mark" aria-hidden="true"><i /><b /></span>
            <span>QUANTORA <em>AI</em></span>
          </Link>
          <Link className="auth-back-link" to="/">← Back to Home</Link>
        </header>

        <div className="auth-brand-content">
          <p className="auth-eyebrow"><span /> QUANTITATIVE PAPER WORKSTATION</p>
          <h1>Trade with precision.<br />Learn without risk.</h1>
          <p className="auth-brand-copy">
            Real-time Yahoo Finance market data, multi-currency paper accounts, OHLC candlestick charts, and FastAPI AI signals.
          </p>

          <div className="auth-capital-grid">
            <article className="auth-capital-tile">
              <span className="auth-capital-market"><i /> INDIA · NSE</span>
              <b>₹10,00,000</b>
              <span>India (NSE) Paper Capital</span>
            </article>
            <article className="auth-capital-tile">
              <span className="auth-capital-market"><i /> UNITED STATES</span>
              <b>$100,000</b>
              <span>US (NASDAQ/NYSE) Paper Capital</span>
            </article>
          </div>

          <ul className="auth-benefits">
            <li><span aria-hidden="true">✓</span> 2-step OTP email verification &amp; first-time Google Sign-Up</li>
            <li><span aria-hidden="true">✓</span> Live NSE &amp; US quotes with SMA/RSI/ATR AI signals</li>
            <li><span aria-hidden="true">✓</span> Risk-guarded Auto-Trade &amp; strategy backtesting</li>
          </ul>
        </div>

        <footer className="auth-left-footer">
          <span className="auth-footer-dot" /> PAPER TRADING ENVIRONMENT
          <span>MARKET PRACTICE, WITHOUT LIVE ORDERS</span>
        </footer>
      </section>

      <section className="auth-right">
        <div className="auth-card">
          <header className="auth-card-heading">
            <p className="auth-card-kicker">QUANTORA AI ACCOUNT</p>
            <h2>{title}</h2>
            <p>{description}</p>
          </header>

          <div className="auth-tabs" role="tablist" aria-label="Account options">
            {[
              ['login', 'Sign In'],
              ['register', 'Create Account'],
            ].map(([tabMode, label]) => (
              <button
                type="button"
                role="tab"
                aria-selected={mode === tabMode}
                className={mode === tabMode ? 'active' : ''}
                key={tabMode}
                onClick={() => switchMode(tabMode)}
              >
                {label}
              </button>
            ))}
          </div>

          {(mode === 'register' || mode === 'forgot') && (
            <div className="auth-step-indicator" aria-label={`Step ${step} of 2`}>
              <span className={step >= 1 ? 'complete' : ''}><i>1</i> {mode === 'register' ? 'Account details' : 'Email address'}</span>
              <b />
              <span className={step >= 2 ? 'complete' : ''}><i>2</i> {mode === 'register' ? 'Verify email' : 'Reset password'}</span>
              <small>STEP {step} OF 2</small>
            </div>
          )}

          {error && <div className="auth-message auth-message-error" role="alert">{error}</div>}
          {notice && <div className="auth-message auth-message-success" role="status">{notice}</div>}

          <form className="auth-form" onSubmit={submit}>
            {mode === 'register' && step === 1 && (
              <label className="auth-field">
                <span>Full name</span>
                <input name="name" autoComplete="name" placeholder="Your name" value={form.name} onChange={update} required />
              </label>
            )}

            {(!isOtpStep || mode === 'register') && (mode === 'login' || step === 1) && (
              <label className="auth-field">
                <span>Email address</span>
                <input name="email" type="email" autoComplete="email" placeholder="you@example.com" value={form.email} onChange={update} required />
              </label>
            )}

            {isOtpStep && (
              <div className="auth-recipient">
                <span>Verification code sent to</span>
                <b>{form.email}</b>
              </div>
            )}

            {mode === 'login' && (
              <label className="auth-field">
                <span className="auth-password-label">Password <button type="button" className="auth-text-button" onClick={() => switchMode('forgot')}>Forgot password?</button></span>
                <input name="password" type="password" autoComplete="current-password" placeholder="Enter your password" value={form.password} onChange={update} required />
              </label>
            )}

            {mode === 'register' && step === 1 && (
              <label className="auth-field">
                <span>Password</span>
                <input name="password" type="password" autoComplete="new-password" minLength={8} placeholder="At least 8 characters" value={form.password} onChange={update} required />
              </label>
            )}

            {isOtpStep && (
              <label className="auth-field auth-otp-field">
                <span>6-digit verification code</span>
                <input
                  name="otp"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  placeholder="000000"
                  value={form.otp}
                  onChange={update}
                  required
                />
              </label>
            )}

            {mode === 'forgot' && step === 2 && (
              <label className="auth-field">
                <span>New password</span>
                <input name="newPassword" type="password" autoComplete="new-password" minLength={8} placeholder="At least 8 characters" value={form.newPassword} onChange={update} required />
              </label>
            )}

            {isOtpStep && (
              <div className="auth-resend-row">
                <span>{seconds > 0
                  ? `Resend code in ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
                  : 'Didn’t receive the code?'}</span>
                <button type="button" onClick={resendCode} disabled={seconds > 0 || submitting}>
                  Resend code
                </button>
              </div>
            )}

            <button className="auth-submit" type="submit" disabled={submitting}>
              {submitting
                ? 'Please wait…'
                : mode === 'login'
                  ? 'Sign In'
                  : mode === 'register'
                    ? (step === 1 ? 'Continue with Email' : 'Verify Email & Create Account')
                    : (step === 1 ? 'Send Reset Code' : 'Reset Password')}
            </button>
          </form>

          {mode !== 'forgot' && step === 1 && (
            <>
              <div className="auth-divider"><span /> OR CONTINUE WITH <span /></div>
              <div className="auth-google-wrap" ref={googleWrapRef}>
                {GOOGLE_CLIENT_ID ? (
                  <GoogleLogin
                    onSuccess={googleSuccess}
                    onError={() => setError('Google sign-in could not start. Please try again.')}
                    width={googleButtonWidth}
                    size="large"
                    shape="rect"
                    theme="outline"
                    text={mode === 'register' ? 'signup_with' : 'signin_with'}
                    useOneTap={false}
                  />
                ) : (
                  <button className="auth-google-unavailable" type="button" disabled title="Set VITE_GOOGLE_CLIENT_ID to enable Google sign-in">
                    <span className="auth-google-g">G</span>
                    Google sign-in is not configured
                  </button>
                )}
              </div>
              {mode === 'register' && <p className="auth-google-note">First-time Google sign-up creates both INR and USD paper portfolios.</p>}
            </>
          )}

          <p className="auth-card-footnote">By continuing, you agree to use Quantora AI for paper trading practice only.</p>
        </div>
      </section>
    </main>
  );
}
