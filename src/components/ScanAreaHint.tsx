import React from "react";
import { ScanFace } from "lucide-react";
import { GateStreamSource } from "../types";
import { formatGateArea, gateAreaStyle, streamGateArea, streamScanArea } from "../utils/gateArea";

interface ScanAreaHintProps {
  stream: GateStreamSource;
  /** Faces the last scan of this stream left out because they were outside the area. */
  facesOutside?: number;
}

/**
 * The scan area of one camera, for the people watching the gate: a diagram of
 * the picture with the area the real-time stream searches for faces, and a
 * legend that says whether the gate scan (the one that opens the door) is
 * bound to the same area or still looks at the whole picture.
 *
 * It is a diagram on purpose - the dashboard never shows a camera picture
 * (owner decision 2026-09-26); the area over a real still is in the camera
 * configuration page ("Vùng cổng"). Renders nothing when the stream has no
 * area, so a box on screen always is the area the server uses.
 */
export const ScanAreaHint: React.FC<ScanAreaHintProps> = ({ stream, facesOutside }) => {
  const area = streamGateArea(stream);
  if (!area) return null;
  const limitsScan = streamScanArea(stream) !== null;
  const outside = typeof facesOutside === "number" && facesOutside > 0 ? facesOutside : 0;
  const box = limitsScan ? "border-emerald-400 bg-emerald-400/20" : "border-cyan-400 bg-cyan-400/15";
  const icon = limitsScan ? "text-emerald-300" : "text-cyan-300";
  return (
    <div
      id={`scan-area-${stream.id}`}
      className={`flex items-start gap-2.5 p-2 rounded-md bg-slate-900 border ${limitsScan ? "border-emerald-700/50" : "border-cyan-800/60"}`}
      role="group"
      aria-label={`Vùng quét khuôn mặt của ${stream.label}: ${formatGateArea(area)}`}
    >
      <div
        className="relative w-28 shrink-0 aspect-video rounded-sm bg-slate-800 border border-dashed border-slate-500"
        aria-hidden="true"
        title="Khung hình camera (sơ đồ, không phải ảnh)"
      >
        <div className={`absolute border-2 flex items-center justify-center ${box}`} style={gateAreaStyle(area)}>
          <ScanFace className={`w-3.5 h-3.5 ${icon}`} />
        </div>
      </div>
      <div className="min-w-0 text-[10px] leading-snug text-slate-300 space-y-1">
        <p className={`font-bold ${icon}`}>Vùng quét khuôn mặt</p>
        <ul className="space-y-0.5" aria-label="Chú giải">
          <li className="flex items-start gap-1.5">
            <span className="mt-0.5 w-3 h-2 shrink-0 rounded-[1px] border border-dashed border-slate-500 bg-slate-800" aria-hidden="true" />
            <span>Khung hình camera (sơ đồ, không phải ảnh).</span>
          </li>
          <li className="flex items-start gap-1.5">
            <span className={`mt-0.5 w-3 h-2 shrink-0 rounded-[1px] border ${box}`} aria-hidden="true" />
            <span>Vùng quét thời gian thực: luồng thời gian thực chỉ tìm khuôn mặt trong khung này.</span>
          </li>
          <li className="flex items-start gap-1.5">
            <ScanFace className={`mt-px w-3 h-3 shrink-0 ${limitsScan ? "text-emerald-300" : "text-slate-400"}`} aria-hidden="true" />
            {limitsScan ? (
              <span>
                Quét cổng (mở cửa): cũng chỉ nhận khuôn mặt trong khung này. Người đứng xa hoặc ngoài khung: bước tới gần
                camera.
              </span>
            ) : (
              <span>Quét cổng (mở cửa): vẫn nhìn toàn khung hình, không bị giới hạn bởi khung này.</span>
            )}
          </li>
        </ul>
        <p className="font-mono text-slate-400">{formatGateArea(area)}</p>
        {outside > 0 && (
          <p className="text-amber-300" aria-live="polite">
            Lượt quét vừa rồi: {outside} khuôn mặt nằm ngoài vùng, không xét.
          </p>
        )}
      </div>
    </div>
  );
};
