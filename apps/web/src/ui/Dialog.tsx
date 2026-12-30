import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { t } from '../i18n.ts';

interface Props {
  title: string;
  onClose: () => void;
  wide?: boolean;
  children: ReactNode;
}

/** The browser's own dialog: it keeps the focus inside and closes on Escape. */
export function Dialog({ title, onClose, wide, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    if (!el.open) el.showModal();
  }, []);
  return (
    <dialog ref={ref} className="dlg" data-wide={wide ? '1' : '0'} aria-label={title} onClose={onClose} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dlg-body">
        <div className="dlg-head">
          <h2 className="el">{title}</h2>
          <button className="b" onClick={onClose}>{t('dialog.close')}</button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
