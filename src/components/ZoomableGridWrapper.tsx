import React, { useEffect, useRef, useState } from 'react';

interface ZoomableGridWrapperProps {
  minWidth: number;
  children: React.ReactNode;
}

function clampZoom(z: number): number {
  return Math.max(0.35, Math.min(1.5, Number(z.toFixed(2))));
}

export const ZoomableGridWrapper: React.FC<ZoomableGridWrapperProps> = ({ minWidth, children }) => {
  const viewportRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  const [zoom, setZoom] = useState<number>(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 640) {
      return clampZoom((window.innerWidth - 34) / minWidth);
    }
    return 1;
  });
  const [boxDims, setBoxDims] = useState<{ w: number; h: number }>({ w: minWidth, h: 320 });

  useEffect(() => {
    const contentEl = contentRef.current;
    const viewportEl = viewportRef.current;
    if (!contentEl || !viewportEl) return;

    const updateMeasure = () => {
      const natW = Math.max(minWidth, viewportEl.clientWidth || minWidth);
      const natH = contentEl.offsetHeight || 320;
      setBoxDims({ w: natW, h: natH });
    };

    updateMeasure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(updateMeasure);
      ro.observe(contentEl);
      ro.observe(viewportEl);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', updateMeasure);
    return () => window.removeEventListener('resize', updateMeasure);
  }, [minWidth, children]);

  const pinchRef = useRef<{ dist: number; baseZoom: number } | null>(null);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      const d = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      pinchRef.current = { dist: d, baseZoom: zoom };
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 2 && pinchRef.current && pinchRef.current.dist > 0) {
      const d = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      setZoom(clampZoom(pinchRef.current.baseZoom * (d / pinchRef.current.dist)));
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (e.touches.length < 2) {
      pinchRef.current = null;
    }
  };

  const handleFit = () => {
    const vw = viewportRef.current?.clientWidth || window.innerWidth - 34;
    setZoom(clampZoom(vw / minWidth));
  };

  const isScaled = zoom !== 1;

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden min-w-0">
      <div className="lg:hidden flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-slate-50 border-b border-slate-200 text-[11px] text-slate-600">
        <span>Pellizca con 2 dedos para achicar o agrandar</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setZoom(z => clampZoom(z - 0.12))}
            className="px-2 py-1 rounded border border-slate-200 bg-white font-semibold"
          >
            −
          </button>
          <span className="font-mono-tabular font-semibold text-slate-800 w-10 text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom(z => clampZoom(z + 0.12))}
            className="px-2 py-1 rounded border border-slate-200 bg-white font-semibold"
          >
            +
          </button>
          <button
            type="button"
            onClick={handleFit}
            className="px-2 py-1 rounded border border-slate-200 bg-white font-medium"
          >
            Encajar
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            className="px-2 py-1 rounded border border-slate-200 bg-white font-medium"
          >
            100%
          </button>
        </div>
      </div>

      <div
        ref={viewportRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        className="overflow-x-auto"
        style={{ touchAction: 'pan-x pan-y' }}
      >
        <div
          style={
            isScaled
              ? {
                  position: 'relative',
                  width: `${Math.ceil(boxDims.w * zoom)}px`,
                  height: `${Math.ceil(boxDims.h * zoom)}px`,
                }
              : undefined
          }
        >
          <div
            ref={contentRef}
            style={
              isScaled
                ? {
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: `${boxDims.w}px`,
                    minWidth: `${minWidth}px`,
                    transformOrigin: 'top left',
                    transform: `scale(${zoom})`,
                  }
                : {
                    width: '100%',
                    minWidth: `${minWidth}px`,
                  }
            }
          >
            {children}
          </div>
        </div>
      </div>
    </div>
  );
};
