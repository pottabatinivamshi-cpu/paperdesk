import { useEffect, useRef, useState, createContext, useContext, useCallback } from 'react';
import { X, Sun, Moon } from 'lucide-react';

export function Modal({ title, onClose, children, footer, wide = false }) {
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function PromptModal({ title, label, initial = '', confirm = 'Save', onSubmit, onClose }) {
  const [v, setV] = useState(initial);
  const ref = useRef(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const submit = () => v.trim() && onSubmit(v.trim());
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" onClick={submit} disabled={!v.trim()}>{confirm}</button>
        </>
      }
    >
      <label className="field">
        <span>{label}</span>
        <input ref={ref} value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} />
      </label>
    </Modal>
  );
}

export function ConfirmModal({ title, message, confirm = 'Delete', danger = true, onConfirm, onClose }) {
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className={`btn ${danger ? 'danger' : 'primary'}`} onClick={onConfirm} autoFocus>{confirm}</button>
        </>
      }
    >
      <p className="modal-text">{message}</p>
    </Modal>
  );
}

const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((text, kind = 'info', ms = 3200) => {
    const id = Math.random();
    setItems((x) => [...x, { id, text, kind }]);
    if (ms) setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), ms);
    return () => setItems((x) => x.filter((t) => t.id !== id));
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>{t.text}</div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function ThemeButton({ theme, toggle }) {
  return (
    <button className="icon-btn" onClick={toggle} title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} aria-label="Toggle theme">
      {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
    </button>
  );
}

export function Logo() {
  return (
    <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true">
      <rect x="5" y="2" width="22" height="28" rx="3" fill="var(--accent)" />
      <rect x="9" y="8" width="6" height="16" rx="1" fill="#fff" />
      <rect x="17" y="8" width="6" height="16" rx="1" fill="#fff" opacity=".75" />
    </svg>
  );
}
