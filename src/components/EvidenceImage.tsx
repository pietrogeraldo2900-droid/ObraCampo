import { useState } from 'react';
import { Camera } from 'lucide-react';

interface EvidenceImageProps {
  src?: string;
  alt: string;
  caption?: string;
  className?: string;
  onClick?: () => void;
}

export function EvidenceImage({
  src,
  alt,
  caption,
  className = 'aspect-[4/3] w-full',
  onClick,
}: EvidenceImageProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`${className} flex flex-col items-center justify-center gap-2 bg-slate-100 border border-slate-200 rounded-md px-4 text-center text-slate-500`}
      >
        <Camera className="w-5 h-5 text-slate-400" strokeWidth={1.75} />
        <span className="text-xs font-medium text-slate-600">
          Sem registro fotográfico anexado
        </span>
      </div>
    );
  }

  return (
    <figure className="space-y-1.5">
      <div
        onClick={onClick}
        role={onClick ? 'button' : undefined}
        tabIndex={onClick ? 0 : undefined}
        onKeyDown={
          onClick
            ? (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onClick();
                }
              }
            : undefined
        }
        className={`${className} overflow-hidden rounded-md border border-slate-200 bg-slate-100 ${
          onClick ? 'cursor-zoom-in focus-visible:outline-2 focus-visible:outline-[#0F4C81]' : ''
        }`}
      >
        <img
          src={src}
          alt={alt}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="w-full h-full object-cover transition-transform duration-200 hover:scale-[1.02]"
        />
      </div>
      {caption && (
        <figcaption className="text-xs text-slate-500 leading-snug">
          {caption}
        </figcaption>
      )}
    </figure>
  );
}
