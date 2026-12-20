export type ScanType = 'ENTRY' | 'EXIT';

export interface Employee {
  id: string;
  name: string;
  employeeCode: string;
  department: string;
  position: string;
  photoUrl: string; // Base64 or URL
  registeredAt: string;
  accessLevel: 'ALL_ACCESS' | 'OFFICE_HOURS' | 'RESTRICTED';
}

export interface AccessLog {
  id: string;
  timestamp: string;
  type: ScanType;
  status: 'GRANTED' | 'DENIED';
  employeeId?: string;
  employeeName?: string;
  employeeCode?: string;
  department?: string;
  /** Validated server image endpoint; list responses never contain raw image bytes. */
  photoSnapshot: string;
  imageUrl?: string;
  hasImage?: boolean;
  confidence: number;
  livenessScore?: number;
  lockAction: string;
  doorName: string;
  reason?: string;
  /**
   * When the camera frame behind this event was captured (ISO-8601 UTC); can be
   * seconds before `timestamp` (when the decision was written). Absent on
   * events recorded before the real-time pipeline.
   */
  capturedAt?: string;
  /** Tracker id of the passage (one person, one event). Absent on older events. */
  trackId?: string;
  /** NVR channel the gate was recorded on at the time of the event. Absent on older events. */
  recordingChannel?: string;
  /** Gate id (N-gate wave). Older events have none: "entry" for type ENTRY, "exit" for EXIT. */
  gateId?: string;
  /** Absent = door scan. "pipeline" = attendance-only event from the real-time pipeline: the door was not opened, no image. */
  source?: 'pipeline';
  /** Set when this event's employee record was later merged into another (the name above stays historical). */
  mergedInto?: { id: string; name: string; employeeCode: string };
}

export interface StrangerPhoto {
  /** The access event of the frame. Several face tiles can share one logId. */
  logId: string;
  /** True while an operator's blur report on this per-face photo stands (src/server/blurReports.ts). */
  blurReported?: boolean;
  /**
   * Identity of this tile in resolve requests: `face:<faceId>` for a per-face
   * record, `log:<logId>` for an older whole-frame capture. Absent from servers
   * older than the per-face wave (then use `log:<logId>`).
   */
  observationId?: string;
  /** Per-face record id, when the tile is one face. */
  faceId?: string;
  /**
   * Validated server image endpoint; retained under the legacy key for
   * compatibility. For a face tile this is the face crop.
   */
  photoSnapshot: string;
  /** Whole frame of the event ("Xem khung hình"); a face tile's photoSnapshot is only the crop. */
  frameUrl?: string;
  imageUrl?: string;
  hasImage?: boolean;
  timestamp: string;
  confidence: number;
  doorName: string;
  reason?: string;
}

/** Best-matching employee for a stranger group (plan 2026-09-29 C1/C2): a suggestion for the operator's merge, never an access decision. */
export interface StrangerClusterSuggestion {
  employeeId: string;
  name: string;
  employeeCode: string;
  /** Best cosine of the group's faces to that employee's templates (0..1). */
  cosine: number;
  /** Cameras on which the employee has no template yet (why the person appeared as a stranger). */
  missingCameras: string[];
}

/** Per-gate shadow-engine accuracy over a window (GET /api/pipeline/shadow-summary). */
export interface ShadowAccuracySummaryView {
  gate: string;
  since: string;
  decisions: number;
  employees: number;
  strangers: number;
  insufficient: number;
  framesUsedZero: number;
  agree: number;
  shadowOnly: number;
  legacyOnly: number;
  identityMismatch: number;
  none: number;
  decisionLatencyP50Ms: number | null;
}

export interface StrangerCluster {
  clusterId: string;
  label: string;
  photos: StrangerPhoto[];
  /** Present when at least one face of the group matches an employee at or above the evidence floor. */
  suggestion?: StrangerClusterSuggestion;
  firstSeen: string;
  lastSeen: string;
  totalSightings: number;
  primaryPhoto: string;
  estimatedGender?: string;
  similarityScore: number | null;
  suggestedName?: string;
  notes?: string;
  clusterVersion?: number;
  status?: 'OPEN' | 'RESOLVED';
  observationCount?: number;
}

export interface QuickRegisterStrangerPayload {
  name: string;
  employeeCode: string;
  department: string;
  position: string;
  accessLevel: 'ALL_ACCESS' | 'OFFICE_HOURS' | 'RESTRICTED';
  sourceLogId: string;
  clusterLogIds: string[];
  retroUpdateLogs?: boolean;
}

export interface SmartLockState {
  /** Door this state belongs to (N-gate wave); absent = "main". */
  doorId?: string;
  lockId: string;
  doorName: string;
  state: 'LOCKED' | 'UNLOCKED' | 'UNLOCKING' | 'LOCKING';
  isLocked: boolean;
  batteryLevel: number;
  signalDbm: number;
  firmwareVersion: string;
  lastActionAt: string;
  lastActionBy: string;
  autoRelockSeconds: number;
  remainingRelockSeconds: number;
  status: 'ONLINE' | 'OFFLINE';
}

export interface MobileNotification {
  id: string;
  title: string;
  body: string;
  timestamp: string;
  type: 'SUCCESS' | 'WARNING' | 'INFO' | 'ALERT';
  read: boolean;
  employeeId?: string;
  employeeName?: string;
}

export interface DetectedFace {
  id: string;
  box2d: [number, number, number, number]; // [ymin, xmin, ymax, xmax] in 0-1000 normalized coordinates
  employeeId?: string;
  employeeName?: string;
  employeeCode?: string;
  department?: string;
  confidence: number;
  livenessScore: number;
  recognized: boolean;
  message?: string;
}

export interface FaceRecognitionResult {
  recognized: boolean;
  employee?: Employee;
  recognizedEmployees?: Employee[];
  detectedFaces: DetectedFace[];
  totalFacesDetected: number;
  authorizedCount: number;
  unauthorizedCount: number;
  processingTimeMs: number;
  confidence: number;
  livenessScore: number;
  message: string;
  lockUnlocked: boolean;
  detectedFeatures?: string;
  log?: AccessLog;
  logs?: AccessLog[];
  engineUsed?: string;
  modelUsed?: string;
  multiThreadUsed?: boolean;
  workerId?: number;
  threadLatencyMs?: number;
}

export type RecognitionEngineMode = "GOOGLE_GEMINI" | "LOCAL_BIOMETRIC" | "HYBRID_AUTO";
export type GoogleAiModel =
  | "gemini-3.8-flash"
  | "gemini-flash-latest"
  | "gemini-3.1-flash-lite"
  | "gemini-3.1-pro-preview";
export type LocalBiometricModel =
  | "blazeface-arcface-sota"
  | "mediapipe-facemesh-dense"
  | "mobilefacenet-quantized";

export interface AiRecognitionConfig {
  engineMode: RecognitionEngineMode;
  googleAi: {
    model: GoogleAiModel;
    temperature: number;
    minConfidence: number; // 50 - 99
    useSystemFallback: boolean;
    customPrompt?: string;
  };
  localModel: {
    modelArchitecture: LocalBiometricModel;
    similarityThreshold: number; // 0.50 - 0.95
    livenessSensitivity: "LOW" | "MEDIUM" | "HIGH";
    maxFaces: number; // 1 - 8
    autoContrast: boolean;
    antiSpoofing: boolean;
  };
  hybridSettings: {
    localPreFilterThreshold: number; // e.g. 0.85
    fallbackToCloudOnUnknown: boolean;
  };
}

export interface BenchmarkResult {
  googleAiResult?: {
    model: string;
    latencyMs: number;
    recognized: boolean;
    facesCount: number;
    detectedEmployees: string[];
    confidence: number;
    livenessScore: number;
    message: string;
    error?: string;
  };
  localResult: {
    model: string;
    latencyMs: number;
    recognized: boolean;
    facesCount: number;
    detectedEmployees: string[];
    confidence: number;
    livenessScore: number;
    cosineSimilarity: number;
    message: string;
  };
  speedDifference: string;
  recommendation: string;
}

export interface WebhookLog {
  id: string;
  timestamp: string;
  url: string;
  method: string;
  /** Text only since 2026-11-25; `attachments` exists only on older records. */
  payload: {
    text: string;
    attachments?: Array<{
      title: string;
      [key: string]: any;
    }>;
  };
  statusCode?: number;
  statusText?: string;
  responseBody?: string;
  success: boolean;
  error?: string;
  scanType: ScanType;
  userName: string;
}

export interface WebhookConfig {
  enabled: boolean;
  url: string;
  gateInTitle: string;
  gateOutTitle: string;
  includeEmployeeCode: boolean;

  // ---- Stranger ("người lạ") alert ----
  /** Send a webhook when an unrecognised face is captured. Default true. */
  strangerAlertEnabled?: boolean;
  /** Attachment title for the alert, e.g. "[[CẢNH BÁO NGƯỜI LẠ]]". */
  strangerTitle?: string;
  /** Link text shown in the chat message, e.g. "Xem cụm ảnh người lạ". */
  strangerLinkLabel?: string;
  /**
   * Public base URL of this app, used to build the click-through link.
   * Falls back to the APP_URL env var, then to the request's own origin.
   * No trailing slash, e.g. "https://stg-gate-watch.vota.vn".
   */
  appBaseUrl?: string;
  /** Minimum seconds between two stranger alerts, to avoid flooding. Default 60. */
  strangerCooldownSeconds?: number;
}

/**
 * Deep link into the stranger-cluster panel.
 *   `<base>/#strangers`            → open the panel
 *   `<base>/#strangers/<logId>`    → open it with the cluster holding that sighting selected
 * Hash-based so no server route is needed and the SPA redirect rules still apply.
 */
export const STRANGER_DEEP_LINK_HASH = "strangers";

/** "NONE" may be stored, but the server never dispatches a command without a token scheme (fail closed). */
export type DoorAuthHeaderType = "BEARER" | "API_KEY" | "CUSTOM_HEADER" | "QUERY_PARAM" | "NONE";

/** One door and its controller (N-gate wave). The legacy single door is id "main". */
export interface DoorConfig extends DoorControllerConfig {
  id: string;
  label: string;
}

export interface DoorControllerConfig {
  /** All doors (servers from the N-gate wave on); the top-level fields mirror door "main". */
  doors?: DoorConfig[];
  enabled: boolean;
  apiUrl: string;
  /** Write-only: the server never returns a token (responses carry hasApiToken). */
  apiToken: string;
  /** In responses: whether a token is stored for this door. */
  hasApiToken?: boolean;
  authHeaderType: DoorAuthHeaderType;
  customHeaderName?: string;
  openMethod: "POST" | "GET" | "PUT";
  closeMethod: "POST" | "GET" | "PUT";
  openPayloadTemplate?: string;
  closePayloadTemplate?: string;
  pulseDurationSeconds: number;
  triggerOnFaceRecognition: boolean;
  triggerOnManualUnlock: boolean;
}

export interface DoorApiLog {
  id: string;
  timestamp: string;
  action: "OPEN" | "CLOSE";
  url: string;
  method: string;
  requestHeaders?: Record<string, string>;
  requestBody?: string;
  statusCode?: number;
  statusText?: string;
  responseBody?: string;
  success: boolean;
  error?: string;
  durationMs: number;
  triggeredBy: string;
}

// ----------------- CAMERA STREAM & GATE IN/OUT CONFIGURATION -----------------
export type CameraSourceType = "CLIENT_UVC" | "RTSP" | "HTTP_MJPEG" | "BACKEND_UVC";

/**
 * One video source attached to a gate. A gate may have several (e.g. the exit
 * gate watched by two NVR channels); `streams[0]` is the PRIMARY stream.
 */
export interface GateStreamSource {
  /** Stable id used in API calls (`?stream=<id>`), e.g. "exit-501". */
  id: string;
  /** Human label shown in the UI, e.g. "BVE-CUA-KHO". */
  label: string;
  sourceType: CameraSourceType;
  // RTSP settings
  rtspUrl?: string;
  rtspTransport?: "TCP" | "UDP";
  // HTTP / MJPEG settings
  httpUrl?: string;
  // Client UVC (Browser MediaDevices) settings
  uvcDeviceId?: string;
  uvcDeviceLabel?: string;
  // Backend UVC (Server /dev/videoX) settings
  backendDevicePath?: string;
  resolution?: "1920x1080" | "1280x720" | "640x480" | "AUTO";
  fps?: number;
  /** Disabled streams are kept in config but never captured or scanned. */
  enabled: boolean;
  /** Lower runs/shows first. The lowest-priority enabled stream is the primary. */
  priority: number;
  /** Gate area as picture fractions (real-time pipeline ROI); null/absent = whole picture. */
  roi?: { x: number; y: number; w: number; h: number } | null;
  /** true = gate scans (the path that can open the door) only use faces inside `roi`. */
  roiLimitsScan?: boolean;
}

/**
 * Server-side auto-scan ("watch") for one gate. This replaces the browser
 * timer that used to drive scanning: a backend job keeps watching whether or
 * not anyone has the dashboard open.
 */
export interface GateWatchConfig {
  enabled: boolean;
  /**
   * Seconds between the END of one scan and the start of the next. A scan of
   * a 2-stream gate takes ~2.6 s at frames=1, so the real cadence is
   * intervalSeconds + scan duration; ticks are never allowed to overlap.
   */
  intervalSeconds: number;
  /** Frames per stream per scan (1-5). More frames = more evidence, more time. */
  frames: number;
}

/** Live state of a gate's backend watcher, for the dashboard and diagnostics. */
export interface GateWatchRuntime {
  /** Gate id (N-gate wave): key watchers by this, never by `gate` (several gates can share a direction). */
  gateId?: string;
  /** Display label of the gate. */
  gateLabel?: string;
  gate: "ENTRY" | "EXIT";
  enabled: boolean;
  /** Real-time pipeline rollout for this gate: legacy watcher, shadow, or live. */
  pipelineMode?: "legacy" | "shadow" | "live";
  /** Set when the configured mode is not available in this build and legacy runs instead. */
  pipelineModeRequested?: "legacy" | "shadow" | "live";
  /** Where the requested mode came from: the camera config (set in the app) or the environment. */
  pipelineModeSource?: "config" | "env";
  /** The gate's pipeline posts the employee chat message (and attendance-only rows) while it runs. */
  pipelineNotify?: boolean;
  /** Where that choice came from: the camera config (set in the app) or PIPELINE_NOTIFY_GATES. */
  pipelineNotifySource?: "config" | "env";
  /** Real-time pipeline stream health (shadow/live only). */
  pipelineState?: {
    status: "starting" | "streaming" | "stale" | "reconnecting" | "stopped";
    fps: number;
    newestFrameAgeMs: number | null;
    reconnects: number;
    lastError?: string;
    lastErrorAt?: string;
    since: string;
  };
  /** Real-time pipeline decisions (shadow/live only). */
  pipelineStats?: {
    lastDecisionLatencyMs?: number;
    decisions?: number;
    employees?: number;
    strangers?: number;
    insufficient?: number;
    framesProcessed?: number;
    /** Newest frames not processed because the gate worker was still busy. */
    framesDroppedBusy?: number;
    framesSkippedNoContext?: number;
    lastLoopMs?: number;
    contextOk?: boolean;
    worker?: {
      state: string;
      restarts: number;
      engineReady: boolean;
      openTracks: number;
      /** Detector input geometry in use (PIPELINE_DETECT_INPUT -> resolved shape). */
      detectInput?: string;
      /** Track and embedding totals since the gate worker started (diagnostics; reset by a worker restart). */
      tracks?: {
        ended: number;
        unconfirmed: number;
        merged: number;
        embeddingsUnconfirmed: number;
        conflicts: number;
        reseeds: number;
      };
    };
    contextReason?: string;
    lastError?: string;
  };
  intervalSeconds: number;
  frames: number;
  /** True while a scan is actually in flight. */
  running: boolean;
  lastRunAt?: string;
  lastDurationMs?: number;
  /** How the last scan got its frame(s): the gate's always-open stream, or a fresh camera connection. */
  lastCaptureSource?: "shared-stream" | "camera";
  /** Time spent getting the frame(s) in the last scan (0 for the shared stream). */
  lastCaptureMs?: number;
  /** FusionDecision.basis of the last completed scan. */
  lastBasis?: string;
  lastRecognized?: boolean;
  lastEmployeeName?: string;
  lastError?: string;
  /** Consecutive failed scans; the watcher backs off rather than hammering a dead camera. */
  consecutiveErrors: number;
  /** Scans completed since the watcher was last started. */
  totalRuns: number;
  nextRunAt?: string;
}

export interface GateStreamConfig {
  gateType: "ENTRY" | "EXIT";
  name: string;
  enabled: boolean;
  /** Backend auto-scan for this gate. Absent means disabled. */
  watch?: GateWatchConfig;
  /** Real-time pipeline mode configured in the app; absent = server default. */
  pipelineMode?: "legacy" | "shadow" | "live";
  /** Real-time pipeline chat messages set in the app (admin); absent = server default. */
  pipelineNotify?: boolean;
  /**
   * All video sources for this gate. Optional for backward compatibility:
   * when absent or empty, the server derives a single stream from the legacy
   * single-stream fields below. The server always keeps the legacy fields
   * mirrored from the primary stream so older clients keep working.
   */
  streams?: GateStreamSource[];
  // ---- Legacy single-stream fields (mirror of the primary stream) ----
  sourceType: CameraSourceType;
  // RTSP settings
  rtspUrl?: string;
  rtspTransport?: "TCP" | "UDP";
  // HTTP / MJPEG settings
  httpUrl?: string;
  // Client UVC (Browser MediaDevices) settings
  uvcDeviceId?: string;
  uvcDeviceLabel?: string;
  resolution?: "1920x1080" | "1280x720" | "640x480" | "AUTO";
  fps?: number;
  // Backend UVC (Server /dev/videoX) settings
  backendDevicePath?: string;
  autoStart: boolean;
  reconnectIntervalSeconds: number;
}

// ----------------- REAL FACE ENGINE (Phase 1): TEMPLATES & MULTI-STREAM FUSION -----------------

/** One enrolled face embedding for an employee. An employee may have many. */
export interface FaceTemplate {
  id: string;
  employeeId: string;
  /** L2-normalised embedding; length must match `dims`. */
  embedding: number[];
  dims: number;
  /** Which model produced it, e.g. "arcface_w600k_r50". Never compare across tags. */
  modelTag: string;
  source: "enrollment" | "merge" | "manual" | "auto" | "adaptation";
  /** 0-1 capture quality (size × sharpness × detector score). */
  quality: number;
  capturedAt: string;
  sourceLogId?: string;
  /** Which camera stream captured it, when known. */
  streamId?: string;
}

/** One detected face from one frame of one stream, already embedded. */
export interface FaceObservation {
  streamId: string;
  streamLabel?: string;
  frameIndex?: number;
  embedding: number[];
  /** 0-1 capture quality; weights this observation in fusion. */
  quality: number;
  detectorScore: number;
  /** Edge energy of the aligned face (faceEdgeEnergy); storage floors only. */
  edgeEnergy?: number;
  /** Recogniser feature strength before normalisation (embedFaceWithStrength); storage floors only. */
  featureNorm?: number;
  /** Face box in source-frame pixels [x1, y1, x2, y2]. */
  box?: [number, number, number, number];
  /** Source frame [width, height] in pixels, for the cut-off-head storage floor. */
  frameSize?: [number, number];
}

/** Best gallery match for one observation. */
export interface ObservationMatch {
  streamId: string;
  frameIndex?: number;
  employeeId?: string;
  /** Best cosine against that employee's templates (max over templates). */
  cosine: number;
  /** Runner-up employee cosine, for margin/ambiguity checks. */
  secondCosine: number;
  secondEmployeeId?: string;
  quality: number;
}

export interface FusionThresholds {
  /** Single-observation accept threshold (one strong view is enough). */
  acceptSingle: number;
  /** Minimum per-observation cosine for an observation to count as agreeing evidence. */
  minEvidence: number;
  /** Quality-weighted mean cosine required when accepting on multi-view agreement. */
  acceptFused: number;
  /** Observations (frames × streams) that must agree for a fused accept. */
  minAgreeing: number;
  /** Minimum gap between best and runner-up identity to avoid ambiguous accepts. */
  minMargin: number;
}

export interface FusionDecision {
  recognized: boolean;
  employeeId?: string;
  /** 0-1 confidence derived from fused cosine, agreement and margin. */
  confidence: number;
  /** Quality-weighted mean cosine of the agreeing observations for the winner. */
  fusedCosine: number;
  /** Best single cosine for the winner. */
  bestCosine: number;
  /** How many observations agreed on the winner, and across how many distinct streams. */
  agreeingObservations: number;
  agreeingStreams: number;
  /** "single-strong" | "multi-agree" | "rejected-weak" | "rejected-ambiguous" | "rejected-no-face" */
  basis: string;
  /** Per-identity evidence, best first - for UI/audit. */
  candidates: Array<{ employeeId: string; fusedCosine: number; bestCosine: number; observations: number; streams: number }>;
  perObservation: ObservationMatch[];
  thresholds: FusionThresholds;
}

/** Per-stream outcome inside a multi-stream gate scan (`POST /api/camera-streams/scan-rtsp`). */
export interface GateStreamScanResult {
  streamId: string;
  streamLabel: string;
  success: boolean;
  frameCaptureDurationMs?: number;
  recognized: boolean;
  totalFacesDetected: number;
  detectedFaces: DetectedFace[];
  /** Faces the scan left out because they were outside the stream's recognition area. */
  facesOutsideArea?: number;
  error?: string;
}

/**
 * A gate (N-gate wave, src/server/gates.ts): stable slug id, direction for
 * reports, the door it opens. The legacy gates "entry" and "exit" always exist
 * (they can be disabled, not deleted); further gates can be added and removed.
 */
export interface GateConfig extends GateStreamConfig {
  id: string;
  direction: ScanType;
  /** Display name; falls back to `name`. */
  label?: string;
  /** Door this gate's grants open; absent = the legacy single door "main". */
  doorId?: string;
}

export interface CameraStreamsConfig {
  /** All gates, in display order (servers from the N-gate wave on). */
  gates?: GateConfig[];
  /** Legacy view of gate "entry" (kept for older clients). */
  entryGate: GateStreamConfig;
  /** Legacy view of gate "exit" (kept for older clients). */
  exitGate: GateStreamConfig;
  workerThreadsCount: number;
  multiThreadEnabled: boolean;
  autoFailoverToClientUvc: boolean;
  maxFpsPerStream: number;
  backendCaptureFps: number;
}

export interface WorkerThreadStatus {
  id: number;
  status: "IDLE" | "BUSY";
  tasksCompleted: number;
  lastLatencyMs: number;
  currentTaskId?: string | null;
  startedAt?: string;
}

export interface ThreadPoolTelemetry {
  enabled: boolean;
  workerThreadsCount: number;
  activeWorkers: number;
  queueDepth: number;
  totalProcessed: number;
  averageLatencyMs: number;
  workers: WorkerThreadStatus[];
}

