import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { browseFolders, type FolderListing } from '../lib/store';
import { ChevronRight, CloseIcon, FolderIcon } from './icons';

const FOCUSABLE = 'button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

interface FolderPickerProps {
  /** Path currently typed in the sibling input: the browser opens here when valid, else at home. */
  value?: string;
  onPick: (path: string) => void;
  disabled?: boolean;
  className?: string;
}

/**
 * "Browse…" button + nested folder-browser dialog. Lists local subfolders through
 * `/api/fs/dirs` (bridge-side), so it works on phones and remote browsers too.
 */
export function FolderPicker({ value, onPick, disabled, className }: FolderPickerProps) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [listing, setListing] = useState<FolderListing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const requestRef = useRef(0);
  const titleId = useId();

  const load = useCallback(async (path: string) => {
    const ticket = ++requestRef.current;
    setLoading(true);
    setError(null);
    let res = await browseFolders(path);
    if (!res.ok && path.trim() && path.trim() !== '~') res = await browseFolders('~');
    if (ticket !== requestRef.current) return;
    setLoading(false);
    if (res.ok) {
      setListing(res.listing);
    } else {
      setListing(null);
      setError(res.error);
    }
  }, []);

  const close = useCallback(() => {
    requestRef.current++;
    setOpen(false);
    setLoading(false);
    triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    void load(value?.trim() || '~');
    panelRef.current?.focus();
    // Only reload when the dialog opens; typed value changes while closed don't matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, load]);

  function onPanelKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      e.nativeEvent.stopImmediatePropagation();
      close();
      return;
    }
    if (e.key !== 'Tab') return;
    const panel = panelRef.current;
    if (!panel) return;
    const items = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)];
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && (active === first || active === panel || !panel.contains(active))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (active === last || active === panel)) {
      e.preventDefault();
      first.focus();
    }
  }

  function pickCurrent() {
    if (!listing) return;
    close();
    onPick(listing.path);
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`btn folder-picker-trigger${className ? ` ${className}` : ''}`}
        onClick={() => setOpen(true)}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <FolderIcon size={15} />
        <span>Browse…</span>
      </button>
      {open ? (
        <>
          <div className="folder-picker-backdrop" onClick={close} aria-hidden="true" />
          <div
            ref={panelRef}
            className="panel folder-picker"
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            tabIndex={-1}
            onKeyDown={onPanelKeyDown}
          >
            <div className="folder-picker-head">
              <h3 id={titleId} className="font-pixel text-[15px] leading-none text-[#ffd27a]">
                Choose a folder
              </h3>
              <button
                type="button"
                className="btn btn-icon folder-picker-close"
                onClick={close}
                aria-label="Close folder browser"
              >
                <CloseIcon size={16} />
              </button>
            </div>

            <p className="folder-picker-path" title={listing?.path}>
              {listing?.path ?? '…'}
            </p>

            <div className="folder-picker-tools">
              <button
                type="button"
                className="btn"
                onClick={() => listing?.parent && void load(listing.parent)}
                disabled={loading || !listing?.parent}
              >
                Up one level
              </button>
              <button type="button" className="btn" onClick={() => void load('~')} disabled={loading}>
                Home
              </button>
            </div>

            {error ? (
              <p className="onboarding-error folder-picker-error" role="alert">
                {error}
              </p>
            ) : loading && !listing ? (
              <p className="folder-picker-note">Loading folders…</p>
            ) : listing ? (
              listing.dirs.length > 0 ? (
                <ul className="folder-picker-list" aria-label={`Subfolders in ${listing.path}`}>
                  {listing.dirs.map((dir) => (
                    <li key={dir.path}>
                      <button
                        type="button"
                        className="folder-picker-row"
                        onClick={() => void load(dir.path)}
                        disabled={loading}
                        title={dir.path}
                      >
                        <FolderIcon size={16} />
                        <span className="min-w-0 flex-1 truncate">{dir.name}</span>
                        <ChevronRight size={15} />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="folder-picker-note">No subfolders here — you can still use this folder.</p>
              )
            ) : null}

            <div className="folder-picker-foot">
              <button type="button" className="btn" onClick={close}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={pickCurrent}
                disabled={loading || !listing}
              >
                {loading ? 'Loading…' : 'Use this folder'}
              </button>
            </div>
          </div>
        </>
      ) : null}
    </>
  );
}
