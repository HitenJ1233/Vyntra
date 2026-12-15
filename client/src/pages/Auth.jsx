import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowUpRight, Eye, EyeOff, Sparkles } from 'lucide-react';
import api from '../lib/api';
import { useAuth } from '../context/AuthContext';
import BrandLogo from '../components/BrandLogo';

export default function Auth({ mode = 'login' }) {
  const isSignup = mode === 'signup'; const [form, setForm] = useState({ name: '', email: '', password: '' }); const [showPassword, setShowPassword] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const googleButton = useRef(null); const googleBusy = useRef(false); const googleHandlers = useRef(null); const { acceptSession } = useAuth(); const navigate = useNavigate(); const location = useLocation();
  const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim();
  googleHandlers.current = { acceptSession, navigate, returnTo: location.state?.from || '/studio' };
  useEffect(() => {
    if (!googleClientId || !googleButton.current) return undefined;
    const scriptId = 'google-identity-services';
    let script = document.getElementById(scriptId);
    const handleScriptError = () => setError('Google sign-in could not load. Check your connection and try again.');
    const renderGoogleButton = () => {
      if (!window.google?.accounts?.id || !googleButton.current) return;
      window.google.accounts.id.initialize({
        client_id: googleClientId,
        callback: async ({ credential }) => {
          if (!credential || googleBusy.current) return;
          googleBusy.current = true;
          setError('');
          setBusy(true);
          try {
            const { data } = await api.post('/auth/google', { credential });
            googleHandlers.current.acceptSession(data);
            googleHandlers.current.navigate(googleHandlers.current.returnTo);
          } catch (err) {
            setError(err.response?.data?.message || 'Google sign-in failed. Please try again.');
          } finally {
            googleBusy.current = false;
            setBusy(false);
          }
        }
      });
      googleButton.current.replaceChildren();
      window.google.accounts.id.renderButton(googleButton.current, {
        theme: 'outline',
        size: 'large',
        shape: 'rectangular',
        text: isSignup ? 'signup_with' : 'signin_with',
        width: Math.max(240, Math.min(googleButton.current.clientWidth || 320, 360))
      });
    };
    if (window.google?.accounts?.id) {
      renderGoogleButton();
      return undefined;
    }
    if (!script) {
      script = document.createElement('script');
      script.id = scriptId;
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }
    script.addEventListener('load', renderGoogleButton);
    script.addEventListener('error', handleScriptError);
    return () => {
      script.removeEventListener('load', renderGoogleButton);
      script.removeEventListener('error', handleScriptError);
    };
  }, [googleClientId, isSignup]);
  const change = e => setForm({ ...form, [e.target.name]: e.target.value });
  const submit = async e => { e.preventDefault(); setError(''); setBusy(true); try { const { data } = await api.post(`/auth/${isSignup ? 'register' : 'login'}`, form); acceptSession(data); navigate(location.state?.from || '/studio'); } catch (err) { setError(err.response?.data?.message || 'Could not sign you in. Check the API connection.'); } finally { setBusy(false); } };
  return <div className="auth-page"><Link to="/" className="back-home"><ArrowLeft size={16}/> Back to Vyntra</Link><div className="auth-layout"><div className="auth-promo"><div className="eyebrow"><Sparkles size={14}/> YOUR CORNER OF THE INTERNET</div><h1>Good content.<br/><span>Good company.</span></h1><p>Find creators who get you. Share what you make. Stay curious.</p><div className="promo-art"><div className="promo-orbit orbit-a"/><div className="promo-orbit orbit-b"/><span>V</span><small>STREAM BEYOND</small></div><div className="auth-footnote">NO NOISE. JUST YOUR NEXT FAVOURITE.</div></div><div className="auth-card"><div className="auth-card-brand"><BrandLogo size="sm" /></div><div className="eyebrow muted">{isSignup ? 'START SOMETHING' : 'GOOD TO HAVE YOU BACK'}</div><h2>{isSignup ? 'Create your account' : 'Welcome back.'}</h2><p className="auth-subtitle">{isSignup ? 'Your next favourite thing starts here.' : 'Pick up where your curiosity left off.'}</p><form onSubmit={submit} className="auth-form">{isSignup && <label>Your name<input name="name" value={form.name} onChange={change} placeholder="What should we call you?" required maxLength={60}/></label>}<label>Email address<input name="email" type="email" value={form.email} onChange={change} placeholder="you@example.com" required autoComplete="email"/></label><label>Password<div className="password-wrap"><input name="password" type={showPassword ? 'text' : 'password'} value={form.password} onChange={change} placeholder={isSignup ? 'At least 8 characters' : 'Enter your password'} required minLength={isSignup ? 8 : undefined} autoComplete={isSignup ? 'new-password' : 'current-password'}/><button type="button" onClick={() => setShowPassword(!showPassword)} aria-label="Toggle password visibility">{showPassword ? <EyeOff size={17}/> : <Eye size={17}/>}</button></div></label>{error && <div className="form-error">{error}</div>}<button className="primary-button auth-submit" disabled={busy}>{busy ? 'One moment…' : isSignup ? 'Create account' : 'Sign in'} <ArrowUpRight size={17}/></button></form><div className="auth-google"><span className="auth-divider"><span>OR</span></span>{googleClientId ? <div ref={googleButton} className="google-button-slot"/> : <small>Google sign-in needs a VITE_GOOGLE_CLIENT_ID in client/.env.</small>}</div><p className="auth-switch">{isSignup ? 'Already have an account?' : 'New around here?'} <Link to={isSignup ? '/login' : '/signup'}>{isSignup ? 'Sign in' : 'Create an account'}</Link></p><small className="auth-legal">By continuing, you agree to use Vyntra responsibly.</small></div></div></div>;
}
