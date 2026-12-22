'use client';

import Link from 'next/link';
import Image from 'next/image';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';

type Identity = { id: string };
type PortalState = {
  language: 'en' | 'es'; t: (en: string, es: string) => string;
  user: Identity | null; checking: boolean; sessionError: boolean;
  refresh: (background?: boolean) => Promise<boolean>; openLogin: (next?: string) => void;
};
const PortalContext = createContext<PortalState | null>(null);
export function usePortal() {
  const value = useContext(PortalContext);
  if (!value) throw new Error('Portal provider is required');
  return value;
}

export function Portal({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState<'en' | 'es'>('es');
  const [dark, setDark] = useState(false);
  const [user, setUser] = useState<Identity | null>(null);
  const [checking, setChecking] = useState(true);
  const [sessionError, setSessionError] = useState(false);
  const [destination, setDestination] = useState('/businesses');
  const dialog = useRef<HTMLDialogElement>(null);
  const requestVersion = useRef(0);
  const sessionStarted = useRef(false);
  const previousPath = useRef<string | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const pendingNavigation = useRef<{path: string; finish: () => void} | null>(null);
  const viewTransition = useRef<ViewTransition | null>(null);
  const pathname = usePathname();
  const workspace = /^\/(businesses|flows|operations|whatsapp)(\/|$)/.test(pathname);
  const router = useRouter();
  const t = useCallback((en: string, es: string) => language === 'es' ? es : en, [language]);
  const refresh = useCallback(async (background = false) => {
    const version = ++requestVersion.current;
    if (!background) setChecking(true);
    try {
      const response = await fetch('/api/session', { cache: 'no-store' });
      if (!response.ok && response.status !== 401) throw new Error('Session unavailable');
      const identity = response.ok ? await response.json() as Identity : null;
      if (version !== requestVersion.current) return false;
      setUser(identity);
      setSessionError(false);
      return response.ok;
    } catch { if (version === requestVersion.current) { if (!background) setUser(null); setSessionError(true); } return false; }
    finally { if (version === requestVersion.current) setChecking(false); }
  }, []);
  useEffect(() => {
    const background = sessionStarted.current;
    sessionStarted.current = true;
    queueMicrotask(() => { void refresh(background); });
  }, [refresh, pathname]);
  // A native route transition waits for Next to commit, not for a guessed delay.
  // The existing page stays visible until that commit; unsupported browsers still navigate.
  useLayoutEffect(() => {
    const pending = pendingNavigation.current;
    if (pending && pending.path === pathname) pending.finish();
    if (previousPath.current !== null && previousPath.current !== pathname && !document.startViewTransition && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      contentRef.current?.animate([{transform:'translateY(5px) scale(.995)'},{transform:'none'}],{duration:460,easing:'cubic-bezier(.22,.72,.23,1)'});
    }
    previousPath.current = pathname;
  }, [pathname]);
  useEffect(() => () => { pendingNavigation.current?.finish(); viewTransition.current?.skipTransition(); }, []);
  const workspaceTitle = pathname.startsWith('/businesses')
    ? t('Businesses','Negocios')
    : pathname === '/whatsapp' ? 'WhatsApp'
    : pathname === '/operations' ? t('Dashboard','Panel')
    : t('Flow studio','Flujos');
  function navigateWithMotion(event: ReactMouseEvent<HTMLDivElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey
      || !document.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (!(event.target instanceof Element)) return;
    const link = event.target.closest<HTMLAnchorElement>('a[href]');
    if (!link || link.hasAttribute('download') || (link.target && link.target !== '_self') || link.closest('dialog')) return;
    const url = new URL(link.href);
    if (url.origin !== location.origin || url.hash || url.pathname === pathname || url.pathname.startsWith('//')) return;
    const rectangle = link.getBoundingClientRect();
    document.documentElement.style.setProperty('--route-origin-x', String(rectangle.left + rectangle.width / 2) + 'px');
    document.documentElement.style.setProperty('--route-origin-y', String(rectangle.top + rectangle.height / 2) + 'px');
    event.preventDefault();
    pendingNavigation.current?.finish();
    viewTransition.current?.skipTransition();
    const transition = document.startViewTransition(() => new Promise<void>(resolve => {
      // A failed/redirected navigation cannot freeze the page snapshot.
      const finish = () => {
        window.clearTimeout(timeout);
        if (pendingNavigation.current?.finish === finish) pendingNavigation.current = null;
        resolve();
      };
      const timeout = window.setTimeout(finish, 1400);
      pendingNavigation.current = {path: url.pathname, finish};
      router.push(url.pathname + url.search);
    }));
    viewTransition.current = transition;
    void transition.finished.catch(() => {}).finally(() => {
      if (viewTransition.current === transition) {
        viewTransition.current = null;
        document.documentElement.style.removeProperty('--route-origin-x');
        document.documentElement.style.removeProperty('--route-origin-y');
      }
    });
  }
  useEffect(() => {
    const preferred = (navigator.languages ?? [navigator.language])
      .map(locale => locale.toLowerCase().split('-')[0])
      .find(code => code === 'es' || code === 'en');
    let languageChoice: 'es' | 'en' = preferred ?? 'es';
    let darkChoice = matchMedia('(prefers-color-scheme: dark)').matches;
    try {
      const savedLanguage = localStorage.getItem('wa.language');
      if (savedLanguage === 'es' || savedLanguage === 'en') languageChoice = savedLanguage;
      const savedTheme = localStorage.getItem('wa.theme');
      if (savedTheme) darkChoice = savedTheme === 'dark';
    } catch { /* Browser defaults still work without storage. */ }
    queueMicrotask(() => {
      setLanguage(languageChoice);
      setDark(darkChoice);
    });
  }, []);
  useEffect(() => { document.documentElement.lang = language === 'es' ? 'es-CO' : 'en'; }, [language]);
  useEffect(() => { document.documentElement.dataset.theme = dark ? 'dark' : 'light'; }, [dark]);
  function openLogin(next = '/businesses') {
    setDestination(next);
    dialog.current?.showModal();
  }
  function preference(kind: 'language' | 'theme', value: string) {
    try { localStorage.setItem('wa.' + kind, value); } catch { /* Optional persistence. */ }
  }
  return <PortalContext.Provider value={{ language, t, user, checking, sessionError, refresh, openLogin }}>
    <div className="portal-shell" onClickCapture={navigateWithMotion}>
      <a className="skip-link" href="#portal-content">{t("Skip to content","Saltar al contenido")}</a>
    <header className="portal-header">
      <Link className="brand" href="/" aria-label="Ottervia"><Image className="brand-mark" src="/ottervia-mark.webp" width={88} height={45} alt="" unoptimized /><span>Ottervia<span className="brand-sub">{t("CONVERSATION FLOWS", "FLUJOS DE CHAT")}</span></span></Link>
      <nav className="main-nav" aria-label={t('Main navigation', 'Navegación principal')}>
        {workspace ? <>
          <Link href="/businesses" aria-current={pathname.startsWith('/businesses') ? 'page' : undefined}>{t('Businesses', 'Negocios')}</Link>
          <Link href="/whatsapp" aria-current={pathname === '/whatsapp' ? 'page' : undefined}>WhatsApp</Link>
          <Link href="/operations" aria-current={pathname === '/operations' ? 'page' : undefined}>{t('Dashboard', 'Panel')}</Link>
          <Link href="/flows" aria-current={pathname === '/flows' ? 'page' : undefined}>{t('Flow studio', 'Flujos')}</Link>
        </> : <>
        <Link href="/#solutions">{t('Solutions', 'Soluciones')}</Link>
        <Link href="/#purpose">{t('FAQ', 'Preguntas')}</Link>
        <Link href="/#plans">{t('Plans', 'Planes')}</Link>
        <Link href="/#contact">{t('Contact', 'Contacto')}</Link>
      </>}
      </nav>
      <div className="header-actions">
        <div className="language-switch" role="group" aria-label={t('Language', 'Idioma')}>
          {(['en', 'es'] as const).map(lang => <button key={lang} aria-pressed={language === lang} onClick={() => { setLanguage(lang); preference('language', lang); }}>{lang.toUpperCase()}</button>)}
        </div>
        <button className="theme-switch" aria-label={t(dark ? 'Switch to light theme' : 'Switch to dark theme', dark ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro')} aria-pressed={dark} onClick={() => { setDark(!dark); preference('theme', dark ? 'light' : 'dark'); }}>{dark ? '☀' : '☾'}</button>
        {user ? <Link className="button-link compact workspace-action" href="/businesses">{t('My workspace', 'Mi espacio')}</Link> : <button className="compact workspace-action" onClick={() => openLogin()}>{t('Sign in', 'Ingresar')} <span aria-hidden="true">↗</span></button>}
      </div>
      {workspace && <div className="workspace-context" role="group" aria-label={t("Current workspace section","Sección actual del espacio")}><span>{t("My workspace","Mi espacio")}</span><span aria-hidden="true">/</span><strong>{workspaceTitle}</strong></div>}
    </header>
    <div className="portal-content" ref={contentRef} id="portal-content" tabIndex={-1}>{children}</div>
    <footer className="portal-footer"><div><Link className="brand footer-brand" href="/" aria-label="Ottervia"><Image className="brand-mark" src="/ottervia-mark.webp" width={66} height={34} alt="" unoptimized />Ottervia</Link><p>{t('Built for the businesses behind every conversation.', 'Para los negocios detrás de cada conversación.')}</p></div><div className="footer-contact"><Link href="/#contact">{t('Contact Heber Santiago', 'Contactar a Heber Santiago')} ↗</Link><span>{t('For businesses', 'Para negocios')}</span></div><section aria-label={t('Copyright', 'Derechos de autor')} className="copyright"><strong>{t('Copyright', 'Derechos de autor')}</strong><span>© {new Date().getFullYear()} Heber Santiago Alvarez Rincon.</span><span>{t('All rights reserved.', 'Todos los derechos reservados.')}</span></section></footer>
    <dialog ref={dialog} aria-label={t("Sign in", "Ingresar")} className="login-dialog" onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <button className="dialog-close" aria-label={t('Close sign in', 'Cerrar ingreso')} onClick={() => dialog.current?.close()}>×</button>
      <LoginForm onSuccess={() => { dialog.current?.close(); router.push(destination); }} />
    </dialog>
    </div>
  </PortalContext.Provider>;
}

export function LoginForm({ onSuccess }: { onSuccess: () => void }) {
  const { t, refresh } = usePortal();
  const formId = useId();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    setPending(true); setError('');
    try {
      const response = await fetch('/api/session/login', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: String(fields.get('email')).trim(), password: String(fields.get('password')) }) });
      if (!response.ok) { setError(response.status === 401 ? 'credentials' : response.status === 429 ? 'limited' : 'unavailable'); return; }
      form.reset();
      if (await refresh()) onSuccess(); else setError('unavailable');
    } catch { setError('unavailable'); }
    finally { setPending(false); }
  }
  return <div className="login-content">
    <span className="section-kicker">{t('YOUR WORKSPACE', 'TU ESPACIO DE TRABAJO')}</span>
    <h2>{t('Good to see you.', 'Qué bueno verte.')}</h2>
    <p>{t('Sign in to bring your next conversation to life.', 'Ingresa para dar vida a tu próxima conversación.')}</p>
    <form className="account-card" onSubmit={login} aria-busy={pending}>
      <label htmlFor={formId + "-email"}>{t('Email address', 'Correo electrónico')}</label>
      <input id={formId + "-email"} name="email" type="email" autoComplete="username" placeholder="you@business.com" required maxLength={254} disabled={pending} />
      <label htmlFor={formId + "-password"}>{t('Password', 'Contraseña')}</label>
      <input id={formId + "-password"} name="password" type="password" autoComplete="current-password" required maxLength={1024} disabled={pending} />
      {error && <p className="form-feedback" role="alert">{error === 'credentials' ? t('Check your email and password.', 'Revisa tu correo y contraseña.') : error === 'limited' ? t('Too many attempts. Try again later.', 'Demasiados intentos. Intenta más tarde.') : t('Sign-in is unavailable. Please try again.', 'El ingreso no está disponible. Intenta de nuevo.')}</p>}
      <button type="submit" disabled={pending}>{pending ? t('Signing in…', 'Ingresando…') : t('Enter my workspace', 'Entrar a mi espacio')} <span aria-hidden="true">→</span></button>
    </form>
    <Link href="/forgot-password" onClick={event => event.currentTarget.closest('dialog')?.close()}>{t('Forgot your password?', '¿Olvidaste tu contraseña?')}</Link>
    <p className="account-links">{t('New here?', '¿Primera vez aquí?')} <Link href="/signup" onClick={event => event.currentTarget.closest('dialog')?.close()}>{t('Create an account', 'Crear una cuenta')}</Link></p>
  </div>;
}

export function WorkspaceGate({ children }: { children: ReactNode }) {
  const { t, user, checking, sessionError, refresh, openLogin } = usePortal();
  const pathname = usePathname();
  if (checking) return <main className="account-page"><p role="status">{t('Opening your workspace…', 'Abriendo tu espacio…')}</p></main>;
  if (!user) return <main className="workspace-gate"><span className="section-kicker">{t("YOUR WORKSPACE","TU ESPACIO")}</span><h1>{t('Your next great conversation starts here.', 'Tu próxima gran conversación empieza aquí.')}</h1><p>{sessionError ? t('We could not check your session. Please retry.', 'No pudimos verificar tu sesión. Intenta de nuevo.') : t('Sign in to open this part of your workspace.', 'Ingresa para abrir esta parte de tu espacio.')}</p>{sessionError ? <button onClick={() => void refresh()}>{t('Try again', 'Intentar de nuevo')}</button> : <button onClick={() => openLogin(pathname)}>{t('Open my workspace', 'Abrir mi espacio')} →</button>}</main>;
  return children;
}
