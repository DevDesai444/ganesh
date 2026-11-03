"use client";

import {
  useState,
  useCallback,
  useRef,
  useEffect,
  forwardRef,
  useImperativeHandle,
} from "react";
import {
  FileText,
  Play,
  Loader2,
  Download,
  AlertTriangle,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { Button } from "@/components/ui/button";

interface GestureEvent extends Event {
  scale: number;
  rotation: number;
}

interface PdfPreviewProps {
  projectId?: string;
  onTextSelected?: (text: string) => void;
}

export interface PdfPreviewHandle {
  compile: () => Promise<void>;
}

interface PageInfo {
  pageNum: number;
  width: number;
  height: number;
}

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 3.0;
const ZOOM_STEP = 0.15;
const CONTAINER_PADDING = 16;

export const PdfPreview = forwardRef<PdfPreviewHandle, PdfPreviewProps>(
  function PdfPreview({ projectId, onTextSelected }, ref) {
    const [isCompiling, setIsCompiling] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [pages, setPages] = useState<PageInfo[]>([]);
    const [pdfBase64, setPdfBase64] = useState<string | null>(null);
    const [totalPages, setTotalPages] = useState(0);
    const [zoom, setZoom] = useState(1.0);
    const [currentPage, setCurrentPage] = useState(1);
    const [containerWidth, setContainerWidth] = useState(0);

    const scrollContainerRef = useRef<HTMLDivElement>(null);
    const canvasRefs = useRef<Map<number, HTMLCanvasElement>>(new Map());
    const textLayerRefs = useRef<Map<number, HTMLDivElement>>(new Map());
    const pdfDocRef = useRef<unknown>(null);
    const renderingRef = useRef<Set<number>>(new Set());
    const compiledOnceRef = useRef(false);
    const currentZoomRef = useRef(zoom);
    const lastGestureScale = useRef(1);
    currentZoomRef.current = zoom;

    // Measure container width for fit-to-width scaling
    useEffect(() => {
      const container = scrollContainerRef.current;
      if (!container) return;

      const ro = new ResizeObserver((entries) => {
        for (const entry of entries) {
          setContainerWidth(entry.contentRect.width);
        }
      });
      ro.observe(container);
      return () => ro.disconnect();
    }, []);

    const getBaseScale = useCallback(
      (pageWidth: number) => {
        if (containerWidth <= 0 || pageWidth <= 0) return 1;
        return (containerWidth - CONTAINER_PADDING * 2) / pageWidth;
      },
      [containerWidth]
    );

    const handleCompile = useCallback(async () => {
      if (!projectId || isCompiling) return;
      setIsCompiling(true);
      setError(null);

      try {
        const res = await fetch("/api/compile", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ projectUuid: projectId }),
        });

        if (!res.ok) {
          const data = await res.json();
          setError(data.details || data.error || "Compilation failed");
          return;
        }

        const data = await res.json();
        setPdfBase64(data.pdf);

        const pdfBytes = Uint8Array.from(atob(data.pdf), (c) =>
          c.charCodeAt(0)
        );

        const pdfjsLib = await import("pdfjs-dist");
        pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
          "pdfjs-dist/build/pdf.worker.min.mjs",
          import.meta.url
        ).toString();

        const doc = await pdfjsLib.getDocument({ data: pdfBytes }).promise;
        pdfDocRef.current = doc;
        setTotalPages(doc.numPages);

        const pageInfos: PageInfo[] = [];
        for (let i = 1; i <= doc.numPages; i++) {
          const page = await doc.getPage(i);
          const vp = page.getViewport({ scale: 1 });
          pageInfos.push({
            pageNum: i,
            width: vp.width,
            height: vp.height,
          });
        }
        setPages(pageInfos);
        setCurrentPage(1);
      } catch {
        setError("Failed to connect to compilation server");
      } finally {
        setIsCompiling(false);
      }
    }, [projectId, isCompiling]);

    useImperativeHandle(ref, () => ({ compile: handleCompile }), [
      handleCompile,
    ]);

    useEffect(() => {
      if (projectId && !compiledOnceRef.current) {
        compiledOnceRef.current = true;
        handleCompile();
      }
    }, [projectId, handleCompile]);

    const renderPage = useCallback(
      async (pageNum: number, canvas: HTMLCanvasElement) => {
        const doc = pdfDocRef.current as {
          getPage: (n: number) => Promise<{
            getViewport: (opts: { scale: number }) => {
              width: number;
              height: number;
              transform: number[];
            };
            render: (opts: {
              canvasContext: CanvasRenderingContext2D;
              viewport: { width: number; height: number };
            }) => { promise: Promise<void> };
            getTextContent: () => Promise<{
              items: Array<{
                str: string;
                transform: number[];
                width: number;
                height: number;
              }>;
            }>;
          }>;
        } | null;
        if (!doc || renderingRef.current.has(pageNum)) return;
        renderingRef.current.add(pageNum);

        try {
          const page = await doc.getPage(pageNum);
          const origViewport = page.getViewport({ scale: 1 });
          const baseScale = getBaseScale(origViewport.width);
          const scale = baseScale * currentZoomRef.current;
          const dpr = window.devicePixelRatio || 1;
          const renderViewport = page.getViewport({ scale: scale * dpr });
          const displayViewport = page.getViewport({ scale });

          canvas.width = renderViewport.width;
          canvas.height = renderViewport.height;
          canvas.style.width = `${displayViewport.width}px`;
          canvas.style.height = `${displayViewport.height}px`;

          const ctx = canvas.getContext("2d");
          if (!ctx) return;

          await page.render({ canvasContext: ctx, viewport: renderViewport })
            .promise;

          // Render text layer for selection
          const textContent = await page.getTextContent();
          const textLayerDiv = textLayerRefs.current.get(pageNum);
          if (textLayerDiv) {
            textLayerDiv.innerHTML = "";
            const w = displayViewport.width;
            const h = displayViewport.height;
            textLayerDiv.style.setProperty("--scale-factor", String(scale));
            textLayerDiv.style.setProperty(
              "--total-scale-factor",
              String(scale)
            );
            textLayerDiv.style.setProperty("--scale-round-x", "1px");
            textLayerDiv.style.setProperty("--scale-round-y", "1px");
            textLayerDiv.style.width = `${w}px`;
            textLayerDiv.style.height = `${h}px`;

            const pdfjsLib = await import("pdfjs-dist");
            const { TextLayer } = pdfjsLib;
            const textLayer = new TextLayer({
              textContentSource: textContent,
              container: textLayerDiv,
              viewport: displayViewport,
            });
            await textLayer.render();

            // PDF.js may override inline width/height with CSS vars, force it back
            textLayerDiv.style.width = `${w}px`;
            textLayerDiv.style.height = `${h}px`;
          }
        } finally {
          renderingRef.current.delete(pageNum);
        }
      },
      [getBaseScale]
    );

    // Observe page visibility for lazy rendering
    useEffect(() => {
      if (pages.length === 0) return;

      const observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              const pageNum = Number(
                (entry.target as HTMLElement).dataset.page
              );
              const canvas = canvasRefs.current.get(pageNum);
              if (canvas) renderPage(pageNum, canvas);
            }
          }
        },
        {
          root: scrollContainerRef.current,
          rootMargin: "200px",
          threshold: 0.01,
        }
      );

      for (const [, canvas] of canvasRefs.current) {
        observer.observe(canvas);
      }

      return () => observer.disconnect();
    }, [pages, renderPage]);

    // Track current visible page via scroll
    useEffect(() => {
      if (pages.length === 0) return;

      const pageObserver = new IntersectionObserver(
        (entries) => {
          let maxRatio = 0;
          let visiblePage = currentPage;
          for (const entry of entries) {
            if (
              entry.isIntersecting &&
              entry.intersectionRatio > maxRatio
            ) {
              maxRatio = entry.intersectionRatio;
              visiblePage = Number(
                (entry.target as HTMLElement).dataset.page
              );
            }
          }
          if (maxRatio > 0) setCurrentPage(visiblePage);
        },
        {
          root: scrollContainerRef.current,
          threshold: [0, 0.25, 0.5, 0.75, 1],
        }
      );

      const wrappers = scrollContainerRef.current?.querySelectorAll(
        "[data-page]"
      );
      wrappers?.forEach((el) => pageObserver.observe(el));

      return () => pageObserver.disconnect();
    }, [pages, currentPage]);

    // Re-render all pages when zoom or container width changes
    useEffect(() => {
      if (pages.length === 0 || containerWidth <= 0) return;
      for (const [pageNum, canvas] of canvasRefs.current) {
        renderPage(pageNum, canvas);
      }
    }, [zoom, containerWidth, pages, renderPage]);

    // Pinch zoom (Ctrl+wheel for Chromium trackpad, gesture events for Safari)
    useEffect(() => {
      const container = scrollContainerRef.current;
      if (!container) return;

      const handleWheel = (e: WheelEvent) => {
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          e.stopPropagation();
          const delta = -e.deltaY * 0.01;
          setZoom((prev) =>
            Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, prev + delta))
          );
        }
      };

      const handleGestureStart = (e: Event) => {
        e.preventDefault();
        lastGestureScale.current = currentZoomRef.current;
      };

      const handleGestureChange = (e: Event) => {
        e.preventDefault();
        e.stopPropagation();
        const ge = e as GestureEvent;
        if (ge.scale !== undefined) {
          const newZoom = lastGestureScale.current * ge.scale;
          setZoom(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, newZoom)));
        }
      };

      const handleGestureEnd = (e: Event) => {
        e.preventDefault();
      };

      container.addEventListener("wheel", handleWheel, { passive: false });
      container.addEventListener("gesturestart", handleGestureStart, {
        passive: false,
      } as AddEventListenerOptions);
      container.addEventListener("gesturechange", handleGestureChange, {
        passive: false,
      } as AddEventListenerOptions);
      container.addEventListener("gestureend", handleGestureEnd, {
        passive: false,
      } as AddEventListenerOptions);

      return () => {
        container.removeEventListener("wheel", handleWheel);
        container.removeEventListener("gesturestart", handleGestureStart);
        container.removeEventListener("gesturechange", handleGestureChange);
        container.removeEventListener("gestureend", handleGestureEnd);
      };
    }, []);

    // Text selection -> search in source code
    useEffect(() => {
      const container = scrollContainerRef.current;
      if (!container || !onTextSelected) return;

      const handleMouseUp = () => {
        const selection = window.getSelection();
        if (!selection || selection.isCollapsed) return;
        const text = selection.toString().trim();
        if (text.length >= 3) {
          onTextSelected(text);
        }
      };

      container.addEventListener("mouseup", handleMouseUp);
      return () => container.removeEventListener("mouseup", handleMouseUp);
    }, [onTextSelected]);

    const handleZoomIn = useCallback(() => {
      setZoom((prev) => Math.min(MAX_ZOOM, prev + ZOOM_STEP));
    }, []);

    const handleZoomOut = useCallback(() => {
      setZoom((prev) => Math.max(MIN_ZOOM, prev - ZOOM_STEP));
    }, []);

    const handleDownload = useCallback(() => {
      if (!pdfBase64) return;
      const bytes = Uint8Array.from(atob(pdfBase64), (c) => c.charCodeAt(0));
      const blob = new Blob([bytes], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "Dev_C_Desai_2003.pdf";
      a.click();
      URL.revokeObjectURL(url);
    }, [pdfBase64]);

    const setCanvasRef = useCallback(
      (pageNum: number) => (el: HTMLCanvasElement | null) => {
        if (el) canvasRefs.current.set(pageNum, el);
        else canvasRefs.current.delete(pageNum);
      },
      []
    );

    const setTextLayerRef = useCallback(
      (pageNum: number) => (el: HTMLDivElement | null) => {
        if (el) textLayerRefs.current.set(pageNum, el);
        else textLayerRefs.current.delete(pageNum);
      },
      []
    );

    return (
      <div className="flex h-full flex-col bg-[#1e1e1e]">
        {/* Toolbar */}
        <div className="flex items-center justify-between border-b border-[#333] px-3 py-2">
          <div className="flex items-center gap-2">
            {totalPages > 0 ? (
              <span className="text-xs text-gray-400">
                Page {currentPage} of {totalPages}
              </span>
            ) : (
              <span className="text-xs text-gray-500">No pages</span>
            )}
          </div>
          <div className="flex items-center gap-1">
            {pages.length > 0 && (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleZoomOut}
                  className="h-7 w-7 p-0"
                  title="Zoom out"
                >
                  <ZoomOut size={14} />
                </Button>
                <span className="text-xs text-gray-400 w-10 text-center">
                  {Math.round(zoom * 100)}%
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleZoomIn}
                  className="h-7 w-7 p-0"
                  title="Zoom in"
                >
                  <ZoomIn size={14} />
                </Button>
              </>
            )}
            {pdfBase64 && (
              <Button
                variant="ghost"
                size="sm"
                onClick={handleDownload}
                className="h-7 px-2 text-xs"
              >
                <Download size={14} />
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              onClick={handleCompile}
              disabled={isCompiling}
              className="h-7 px-2 text-xs"
            >
              {isCompiling ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <Play size={14} />
              )}
              {isCompiling ? "Compiling..." : "Compile"}
            </Button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 relative overflow-hidden">
          {isCompiling && pages.length > 0 && (
            <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/40">
              <div className="flex items-center gap-2 rounded bg-[#252525] px-4 py-2 text-sm text-gray-300 shadow-lg">
                <Loader2 size={16} className="animate-spin" />
                Compiling...
              </div>
            </div>
          )}

          {error && (
            <div className="mx-2 mt-2 rounded border border-red-800 bg-red-950 p-2 relative z-20">
              <div className="flex items-start gap-2">
                <AlertTriangle
                  size={14}
                  className="mt-0.5 shrink-0 text-red-400"
                />
                <pre className="text-xs text-red-300 whitespace-pre-wrap overflow-auto max-h-32">
                  {error}
                </pre>
              </div>
            </div>
          )}

          {pages.length > 0 ? (
            <div
              ref={scrollContainerRef}
              className="h-full overflow-auto pdf-scroll-container"
              style={{ scrollbarColor: "#555 #1e1e1e" }}
            >
              {/* min-w-max: when a page is wider than the pane, the wrapper grows
                  to the page instead of centering it half off-screen — a flex
                  "items-center" on an overflowing child pushes the overflow to
                  negative x, which can never be scrolled into view. */}
              <div className="flex min-w-max flex-col items-center gap-2 py-3">
                {pages.map((p) => (
                  <div
                    key={p.pageNum}
                    className="relative shadow-md"
                    data-page={p.pageNum}
                  >
                    <canvas
                      ref={setCanvasRef(p.pageNum)}
                      data-page={p.pageNum}
                      style={{ background: "#fff" }}
                    />
                    <div
                      ref={setTextLayerRef(p.pageNum)}
                      className="pdf-text-layer absolute top-0 left-0"
                    />
                  </div>
                ))}
              </div>
            </div>
          ) : (
            !isCompiling && (
              <div
                ref={scrollContainerRef}
                className="flex h-full items-center justify-center"
              >
                <div className="flex flex-col items-center gap-3 text-gray-500">
                  <FileText size={48} className="text-gray-600" />
                  <p className="text-xs text-gray-600">
                    Click Compile to render your LaTeX
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleCompile}
                  >
                    <Play size={14} />
                    Compile PDF
                  </Button>
                </div>
              </div>
            )
          )}
        </div>

        <style jsx global>{`
          .pdf-scroll-container::-webkit-scrollbar {
            width: 8px;
          }
          .pdf-scroll-container::-webkit-scrollbar-track {
            background: #1e1e1e;
          }
          .pdf-scroll-container::-webkit-scrollbar-thumb {
            background: #555;
            border-radius: 4px;
          }
          .pdf-scroll-container::-webkit-scrollbar-thumb:hover {
            background: #777;
          }
          .pdf-text-layer {
            overflow: hidden;
            opacity: 0.25;
            line-height: 1;
            pointer-events: auto;
          }
          .pdf-text-layer span {
            color: transparent;
            position: absolute;
            white-space: pre;
            transform-origin: 0% 0%;
            pointer-events: all;
          }
          .pdf-text-layer span::selection {
            background: rgba(0, 100, 255, 0.4);
          }
          .pdf-text-layer br::selection {
            background: transparent;
          }
        `}</style>
      </div>
    );
  }
);
