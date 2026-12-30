import { useState } from 'react';
import type { FormEvent } from 'react';
import { api, ApiError } from '../api.ts';
import { t } from '../i18n.ts';
import { Mark } from './Header.tsx';

export function Login({ setup, onDone }: { setup: boolean; onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (setup && password.length < 8) return setError(t('login.short'));
    setBusy(true);
    try {
      await (setup ? api.setup(password) : api.login(password));
      onDone();
    } catch (err) {
      const code = err instanceof ApiError ? err.code : '';
      if (code === 'done') return onDone();
      setError(t(code === 'wrong' ? 'login.wrong' : code === 'slow' ? 'login.slow' : code === 'short' ? 'login.short' : 'error.failed'));
      setBusy(false);
    }
  };

  return (
    <div className="ls login" data-theme="dark">
      <form className="pn" onSubmit={submit}>
        <Mark />
        <h1 className="h2">{t(setup ? 'login.setupTitle' : 'login.title')}</h1>
        {setup && <p className="mu">{t('login.setupHint')}</p>}
        <label className="hidden-label" htmlFor="pw">{t('login.password')}</label>
        <input
          id="pw" className="fld" type="password" autoFocus placeholder={t('login.password')} value={password}
          autoComplete={setup ? 'new-password' : 'current-password'} onChange={(e) => setPassword(e.target.value)}
        />
        {error && <p role="alert" style={{ color: 'var(--err)', margin: 0 }}>{error}</p>}
        <button className="b p" disabled={busy}>{t(setup ? 'login.create' : 'login.submit')}</button>
      </form>
    </div>
  );
}
