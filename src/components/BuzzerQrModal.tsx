import { Check, Copy, Lock, Smartphone, X } from 'lucide-react';
import { useState, type CSSProperties } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import type { RoomReaction } from '../types/game';

interface BuzzerQrModalProps {
  open: boolean;
  isSignedIn: boolean;
  buzzerUrl: string;
  gameTitle: string;
  playerCount: number;
  reactions: RoomReaction[];
  onClose: () => void;
  onCopyUrl: () => void;
  onSignIn: () => void;
}

export function BuzzerQrModal({
  open,
  isSignedIn,
  buzzerUrl,
  gameTitle,
  playerCount,
  reactions,
  onClose,
  onCopyUrl,
  onSignIn,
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
      className="no-print fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-hidden"
      onClick={onClose}
    >
      <div
        className="relative z-10 w-full max-w-md bg-stage-850 border border-gold-400/70 rounded-2xl p-6 shadow-2xl animate-clue-pop flex flex-col items-center text-center gap-5"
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

        {!isSignedIn ? (
          <div className="w-full py-6 flex flex-col items-center gap-4">
            <div className="w-12 h-12 rounded-full bg-stage-900 border border-gold-400/50 flex items-center justify-center">
              <Lock className="w-6 h-6 text-gold-400" />
            </div>
            <p className="text-sm text-slate-200 max-w-xs leading-relaxed">
              Sign in as the host to create a protected live buzzer room and QR code for this game.
            </p>
            <button
              type="button"
              onClick={onSignIn}
              className="px-6 py-2.5 rounded-xl bg-gold-500 text-stage-950 text-sm font-bold hover:bg-gold-400 transition-colors cursor-pointer"
            >
              Sign in to Host Buzzers
            </button>
          </div>
        ) : !buzzerUrl ? (
          <div className="w-full py-8 flex flex-col items-center gap-3">
            <Smartphone className="w-8 h-8 text-gold-400 animate-pulse" />
            <p className="text-sm text-slate-200 max-w-xs leading-relaxed">
              Connecting your live buzzer room...
            </p>
          </div>
        ) : (
          <>
            <p className="text-sm text-slate-200 max-w-xs">
              Point your phone camera at the QR code to join{' '}
              <span className="font-semibold text-white">{gameTitle || 'Jeopardy'}</span> and use your live buzzer.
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
          </>
        )}
      </div>

      {/* Live Floating Emoji Reactions — displayed ONLY while enlarged QR modal is open */}
      {reactions.length > 0 && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-20 overflow-hidden"
        >
          {reactions.map((rx) => (
            <div
              key={rx.id}
              className="absolute bottom-14 -translate-x-1/2 flex flex-col items-center animate-reaction-float will-change-transform"
              style={
                {
                  left: `${rx.leftPercent}%`,
                  '--rx-drift': `${rx.driftPx}px`,
                } as CSSProperties
              }
            >
              <span className="text-5xl sm:text-6xl drop-shadow-[0_4px_12px_rgba(0,0,0,0.65)] select-none">
                {rx.emoji}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
