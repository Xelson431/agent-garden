import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { finishOnboarding, setScopeRoots, skipOnboarding, useApp } from '../lib/store';
import { BrandMark, CloseIcon } from './icons';
import { FolderPicker } from './FolderPicker';

/**
 * One-tap folder guesses: the parent of the project the bridge is already
 * watching (so sibling projects show up), then the usual code folders.
 */
export function suggestedScopeRoots(watchedRoot: string | undefined, limit = 4): string[] {
  const out: string[] = [];
  const add = (p: string) => {
    if (p && !out.includes(p)) out.push(p);
  };
  const root = (watchedRoot ?? '').replace(/[\\/]+$/, '');
  const isPosix = root.startsWith('/');
  const isWin = /^[A-Za-z]:[\\/]/.test(root);
  if (isPosix || isWin) {
    const sepIdx = Math.max(root.lastIndexOf('/'), root.lastIndexOf('\\'));
    const parent = sepIdx > 0 ? root.slice(0, sepIdx) : '';
    if (parent && parent !== '/' && !/^[A-Za-z]:$/.test(parent)) {
      add(friendlyHomePath(parent));
    }
  }
  add('~/Documents');
  add('~/Projects');
  add('~/code');
  add('~');
  return out.slice(0, limit);
}

/** `/Users/you` → `~`, `/Users/you/Documents` → `~/Documents` (and `C:\Users\you` on Windows); other paths stay absolute. */
function friendlyHomePath(p: string): string {
  const m = /^(?:\/(?:Users|home)\/[^/]+|[A-Za-z]:\\Users\\[^\\]+)/.exec(p);
  if (!m) return p;
  const rest = p.slice(m[0].length).replace(/\\/g, '/');
  if (!rest) return '~';
  const tilde = `~${rest}`;
  return tilde === '~/Documents' || tilde === '~/Projects' || tilde === '~/code' ? tilde : p;
}

const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

export function FirstRunModal() {
  const open = useApp((s) => s.onboardingOpen);
  const busy = useApp((s) => s.projectBusy);
  const healthRoot = useApp((s) => s.health?.project.root);
  const snapshotRoot = useApp((s) => s.snapshot?.project.root);
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  const watchedRoot = snapshotRoot ?? healthRoot ?? '';
  const suggestions = useMemo(() => suggestedScopeRoots(watchedRoot), [watchedRoot]);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setError(null);
    inputRef.current?.focus();
    return () => {
      if (previous?.isConnected) previous.focus();
    };
  }, [open]);

  if (!open) return null;

  function pick(path: string) {
    setInput(path);
    setError(null);
    inputRef.current?.focus();
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const value = input.trim();
    if (!value || busy) return;
    setError(null);
    const result = await setScopeRoots([value]);
    if (!result.ok) {
      setError(result.error ?? 'Could not save that folder.');
      inputRef.current?.focus();
      return;
    }
    finishOnboarding();
  }

  // Keep Tab inside the card while the backdrop blocks the rest of the page.
  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== 'Tab') return;
    const card = cardRef.current;
    if (!card) return;
    const items = [...card.querySelectorAll<HTMLElement>(FOCUSABLE)];
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && (active === first || !card.contains(active))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  }

  return (
    <div
      className="onboarding-backdrop fixed inset-0 z-50 flex justify-center overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
      aria-describedby="onboarding-desc"
      onKeyDown={onKeyDown}
    >
      <div ref={cardRef} className="panel onboarding-card">
        <div className="flex items-start gap-3">
          <span className="onboarding-mark shrink-0" aria-hidden="true">
            <BrandMark size={38} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-bold tracking-[0.08em] text-[#f6b24a]">Welcome to Agent Garden</p>
            <h2
              id="onboarding-title"
              className="font-pixel mt-1.5 text-[23px] leading-[1.05] text-[#ffd27a] sm:text-[28px]"
            >
              Where do your projects live?
            </h2>
          </div>
          <button
            type="button"
            className="btn btn-icon onboarding-close shrink-0"
            onClick={skipOnboarding}
            aria-label="Skip onboarding"
            title="Skip for now"
          >
            <CloseIcon size={17} />
          </button>
        </div>

        <p id="onboarding-desc" className="mt-3 text-[13.5px] leading-relaxed text-[#e2d3b8]">
          Type or browse to the folder where your coding projects live. Only projects inside the folders you choose
          are listed — nothing else on your computer is scanned.
        </p>

        <form className="mt-4" onSubmit={onSubmit} noValidate>
          <label
            htmlFor="onboarding-path"
            className="block text-[11px] font-bold uppercase tracking-[0.13em] text-[#c9b89a]"
          >
            Project folder
          </label>
          <div className="onboarding-row mt-1.5">
            <input
              ref={inputRef}
              id="onboarding-path"
              className="project-input onboarding-input min-w-0 flex-1"
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                if (error) setError(null);
              }}
              placeholder="~/code  or  /Users/you/projects"
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              autoFocus
              disabled={busy}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? 'onboarding-error' : 'onboarding-hint'}
            />
            <FolderPicker value={input} onPick={pick} disabled={busy} />
          </div>
          <button
            type="submit"
            className="btn btn-primary onboarding-submit mt-2"
            disabled={busy || !input.trim()}
          >
            {busy ? (
              <>
                <span className="pixel-spinner" aria-hidden="true" />
                Scanning folder…
              </>
            ) : (
              'Use this folder for discovery'
            )}
          </button>

          {error ? (
            <p id="onboarding-error" role="alert" className="onboarding-error mt-2">
              {error}
            </p>
          ) : null}

          {suggestions.length > 0 ? (
            <div className="mt-3">
              <p className="text-[11.5px] text-[#b9a688]">Or pick a folder to fill it in:</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {suggestions.map((s) => (
                  <button
                    key={s}
                    type="button"
                    className="onboarding-chip"
                    onClick={() => pick(s)}
                    disabled={busy}
                    title={`Fill in ${s}`}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          <p id="onboarding-hint" className="mt-2.5 text-[11.5px] leading-snug text-[#b9a688]">
            You can add or change folders later from the <strong className="text-[#e6d6b8]">Project</strong> button
            in the top bar.
          </p>

          <div className="onboarding-actions mt-4">
            <button type="button" className="btn onboarding-skip" onClick={skipOnboarding} disabled={busy}>
              Skip for now
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
