import { Check, Copy, Smartphone, X } from 'lucide-react';
import { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';

interface BuzzerQrModalProps {
  open: boolean;
  buzzerUrl: string;
  gameTitle: string;
  playerCount: number;
  onClose: () => void;
  onCopyUrl: () => void;
}

export function BuzzerQrModal({
  open,
  buzzerUrl,
  gameTitle,
  playerCount,
  onClose,
  onCopyUrl,
}: BuzzerQrModalProps) {
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const handleCopy = () => {
    onCopyUrl();
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-stage-850 border border-gold-400/70 rounded-2xl p-6 shadow-2xl animate-clue-pop flex flex-col items-center text-center gap-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-full flex items-center justify-between gap-2 pb-3 border-b border-stage-700">
          <div className="flex items-center gap-2 text-left">
            <Smartphone className="w-5 h-5 text-gold-400 shrink-0" />
            <h2 className="font-display-board text-3xl font-black text-gold-400 leading-none uppercase tracking-wide">
              Scan to Buzz In
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close QR modal"
            className="p-1.5 rounded-lg text-slate-300 hover:bg-stage-800 hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="text-sm text-slate-200 max-w-xs">
          Point your phone camera at the QR code to join <span className="font-semibold text-white">{gameTitle || 'Jeopardy'}</span> and use your live buzzer.
        </p>

        <div className="bg-white p-4 rounded-2xl shadow-lg border-4 border-gold-400">
          <QRCodeSVG
            value={buzzerUrl}
            size={240}
            level="M"
            includeMargin={false}
          />
        </div>

        <div className="w-full bg-stage-950 border border-stage-700 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2">
          <span className="font-mono text-xs text-slate-200 truncate select-all">
            {buzzerUrl}
          </span>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gold-500 text-stage-950 text-xs font-bold hover:bg-gold-400 transition-colors shrink-0 cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>

        <p className="text-xs text-slate-400 tabular-nums">
          {playerCount === 0
            ? 'Waiting for players to join'
            : `${playerCount} ${playerCount === 1 ? 'player' : 'players'} on roster`}
        </p>
      </div>
    </div>
  );
}
