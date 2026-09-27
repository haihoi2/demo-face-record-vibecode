#!/usr/bin/env bash
# One replay run of the scripted (or exported) clips through an ISOLATED gateway.
#
#   tests/master/baseline/run-replay.sh [--name legacy] [--clips-dir /data/test-clips/scripted]
#                                       [--db pg|sqlite] [--off-s 45] [--idle-s 90]
#                                       [--watchers on|off] [--roi-entry x,y,w,h] [--roi-exit x,y,w,h]
#
#   --watchers off   keep the legacy watcher off (shadow runs: pipeline cost and decisions alone)
#   --roi-*          gate area as fractions, set through the stream PUT API
#   MT_SEED_GALLERY=live  copy employees (pseudonymised: id only, no names/photos) and face
#                    templates from the live database READ-ONLY (COPY ... TO STDOUT) into the
#                    throwaway tmpfs PostgreSQL, so real footage is matched against the real gallery
#
# Environment passed through to the gateway: PIPELINE_MODE_ENTRY, PIPELINE_MODE_EXIT
# (acceptance runs of the new pipeline), FACE_DETECT_SIZE, FACE_MIN_SIZE_PX.
# MT_DECISIONS=shadow scores the pipeline_shadow_result stream instead of access logs.
# Also passed through: CAMERA_ALLOWED_HOSTS (default mediamtx-<suffix>: the NET guard must let the
# gateway reach the harness), PIPELINE_DETECTOR_VARIANT, PIPELINE_ORT_THREADS, PIPELINE_WORKER_NICE,
# PIPELINE_DETECT_SIZE, PIPELINE_FPS.
# MT_GW_CPUS   gateway CPU limit (default 2; "none" = no limit, like the live container)
# MT_ABORT_LOAD  abort the run when the host 1-min load average exceeds this 3 samples in a row
# Samplers: gateway CPU (docker stats), /api/health latency every 250 ms, host load average.
#
# What it does (all containers are suffixed -rt-mt; nothing live is touched):
#   1. fresh throwaway PostgreSQL (tmpfs) + fresh gateway on :3116 (127.0.0.1 only)
#   2. MediaMTX harness; collector enrols the fixtures and points both gates at it
#   3. phase "off"  : watchers off, nothing published           -> CPU floor
#   4. phase "idle" : empty scene published, watchers on        -> CPU idle, look cadence
#   5. phase "busy" : the passage sequence, published once      -> decisions vs ground truth
#   6. analyze -> <out>/<name>.json + <name>.md; tear everything down
#
# Results go to /data/test-clips/results/<timestamp>-<name>/ (0700). The metrics
# JSON holds passage ids and fixture labels only, no names or employee ids.
set -euo pipefail

NAME=legacy; CLIPS_DIR=/data/test-clips/scripted; DB=pg; OFF_S=45; IDLE_S=90; WATCHERS=on; ROI_ARGS=()
while [ $# -gt 0 ]; do
  case "$1" in
    --name) NAME="$2"; shift 2 ;;
    --clips-dir) CLIPS_DIR="$2"; shift 2 ;;
    --db) DB="$2"; shift 2 ;;
    --off-s) OFF_S="$2"; shift 2 ;;
    --idle-s) IDLE_S="$2"; shift 2 ;;
    --watchers) WATCHERS="$2"; shift 2 ;;
    --roi-entry) ROI_ARGS+=(--roi-entry "$2"); shift 2 ;;
    --roi-exit) ROI_ARGS+=(--roi-exit "$2"); shift 2 ;;
    *) echo "unknown arg $1" >&2; exit 2 ;;
  esac
done

SUFFIX=rt-mt; PORT=3116; NET=smartface-network
IMAGE="${MT_IMAGE:-smartface-tests:rt-mt}"
MODELS="${MT_MODELS:-/tmp/claude-1001/-opt-etonlab-dev-demo-face-record-vibecode/5a527302-7339-49c6-9657-dcb498390bb8/scratchpad/models}"
WT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
HARNESS="$WT/tests/master/harness/harness.sh"
GW=smartface-verify-$SUFFIX; PG=smartface-verify-pg-$SUFFIX; SSE=mt-sse-$SUFFIX
TS="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="/data/test-clips/results/$TS-$NAME"
umask 077; mkdir -p "$OUT"
log() { echo "[run-replay $(date -u +%H:%M:%S)] $*"; }
now_ms() { echo $(( $(date +%s%N) / 1000000 )); }

cleanup() {
  set +e
  [ -n "${CPU_PID:-}" ] && kill "$CPU_PID" 2>/dev/null
  docker rm -f "$SSE" "health-$SUFFIX" >/dev/null 2>&1
  docker logs "$GW" > "$OUT/gateway.log" 2>&1
  docker rm -f -v "$GW" "$PG" >/dev/null 2>&1
  HARNESS_SUFFIX=$SUFFIX HARNESS_IMAGE=$IMAGE "$HARNESS" down >/dev/null 2>&1
}
trap cleanup EXIT

collect() {
  docker run --rm --network "$NET" --cpus 1 --user "$(id -u):$(id -g)" -e HOME=/tmp \
    -v "$WT/tests/master:/app/tests/master:ro" -v "$WT/tests/integration:/app/tests/integration:ro" \
    -v "$CLIPS_DIR:/clips:ro" -v "$OUT:/out" \
    -e APP_URL="http://$GW:3000" -e OPERATOR_TOKEN=integration-operator-token \
    "$IMAGE" node --import tsx tests/master/baseline/collect.ts "$@"
}

[ -r "$CLIPS_DIR/clips.json" ] || { echo "missing $CLIPS_DIR/clips.json" >&2; exit 1; }
df -h / | awk 'NR==2 { gsub("%","",$5); if ($5+0 >= 85) { print "root disk at " $5 "% - refusing" > "/dev/stderr"; exit 1 } }'

log "fresh gateway ($DB) on 127.0.0.1:$PORT"
docker rm -f -v "$GW" "$PG" >/dev/null 2>&1 || true
DBURL=""
if [ "$DB" = pg ]; then
  docker run -d --name "$PG" --network "$NET" --cpus 1 --tmpfs /var/lib/postgresql:rw,size=1g \
    -e POSTGRES_USER=itest -e POSTGRES_PASSWORD=itest-only -e POSTGRES_DB=itest postgres:18-alpine >/dev/null
  for _ in $(seq 1 60); do docker exec "$PG" pg_isready -U itest -d itest >/dev/null 2>&1 && break; sleep 1; done
  DBURL="postgresql://itest:itest-only@$PG:5432/itest"
fi
GW_CPUS=(--cpus "${MT_GW_CPUS:-2}"); [ "${MT_GW_CPUS:-2}" = none ] && GW_CPUS=()
docker run -d --name "$GW" --network "$NET" -p "127.0.0.1:$PORT:3000" "${GW_CPUS[@]}" --tmpfs /tmp/v:rw,size=512m \
  -v "$MODELS:/models:ro" \
  -e NODE_ENV=production -e ALLOW_SIMULATED_RECOGNITION=false -e ENABLE_DEMO_STRANGER_SEEDS=false -e ENABLE_DEMO_DATA=false \
  -e OPERATOR_ID=itest-operator -e OPERATOR_TOKEN=integration-operator-token -e VIEWER_ID=itest-viewer -e VIEWER_TOKEN=integration-viewer-token \
  -e OPERATOR_SESSION_SECRET=integration-session-secret-123456789 -e DEVICE_INGEST_TOKEN=integration-device-token \
  -e INTERNAL_API_TOKEN=integration-internal-token -e CORS_ALLOWED_ORIGINS=http://allowed.test -e FACE_MODEL_DIR=/models \
  -e PIPELINE_MODE_ENTRY="${PIPELINE_MODE_ENTRY:-}" -e PIPELINE_MODE_EXIT="${PIPELINE_MODE_EXIT:-}" \
  -e CAMERA_ALLOWED_HOSTS="${CAMERA_ALLOWED_HOSTS:-mediamtx-$SUFFIX}" \
  -e PIPELINE_DETECTOR_VARIANT="${PIPELINE_DETECTOR_VARIANT:-}" -e PIPELINE_ORT_THREADS="${PIPELINE_ORT_THREADS:-}" \
  -e PIPELINE_WORKER_NICE="${PIPELINE_WORKER_NICE:-}" -e PIPELINE_DETECT_SIZE="${PIPELINE_DETECT_SIZE:-}" \
  ${PIPELINE_FPS:+-e PIPELINE_FPS=$PIPELINE_FPS} \
  ${FACE_DETECT_SIZE:+-e FACE_DETECT_SIZE=$FACE_DETECT_SIZE} ${FACE_MIN_SIZE_PX:+-e FACE_MIN_SIZE_PX=$FACE_MIN_SIZE_PX} \
  -e DATABASE_URL="$DBURL" -e DATA_DIR=/tmp/v "$IMAGE" npx tsx server.ts >/dev/null
wait_health() { for _ in $(seq 1 120); do curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1 && break; sleep 1; done; sleep 6; }
wait_health

if [ "${MT_SEED_GALLERY:-}" = live ]; then
  [ "$DB" = pg ] || { echo "MT_SEED_GALLERY needs --db pg" >&2; exit 1; }
  log "seeding the gallery from the live database (read-only COPY, pseudonymised employees)"
  docker stop "$GW" >/dev/null
  docker exec smartface-postgres-18 psql -U smartface_user -d smartface_db -At -c \
    "COPY (SELECT id, 'MT-' || id, 'MT-' || id, NULL, NULL, NULL, \"registeredAt\", \"accessLevel\" FROM employees) TO STDOUT" \
    | docker exec -i "$PG" psql -q -U itest -d itest -c \
    "COPY employees (id, name, \"employeeCode\", department, position, \"photoUrl\", \"registeredAt\", \"accessLevel\") FROM STDIN"
  docker exec smartface-postgres-18 psql -U smartface_user -d smartface_db -At -c \
    "COPY (SELECT id, \"employeeId\", embedding, dims, \"modelTag\", source, quality, \"capturedAt\", \"sourceLogId\", \"streamId\" FROM face_templates) TO STDOUT" \
    | docker exec -i "$PG" psql -q -U itest -d itest -c \
    "COPY face_templates (id, \"employeeId\", embedding, dims, \"modelTag\", source, quality, \"capturedAt\", \"sourceLogId\", \"streamId\") FROM STDIN"
  log "seeded: $(docker exec "$PG" psql -At -U itest -d itest -c 'select count(*) from employees')/$(docker exec "$PG" psql -At -U itest -d itest -c 'select count(*) from face_templates') employees/templates"
  docker start "$GW" >/dev/null
  wait_health
fi

log "harness up"
HARNESS_SUFFIX=$SUFFIX HARNESS_IMAGE=$IMAGE "$HARNESS" up
collect setup --clips /clips/clips.json --state /out/state.json --rtsp-base "rtsp://mediamtx-$SUFFIX:8554" "${ROI_ARGS[@]}"

# Samplers: gateway CPU (docker stats, ~2 s), host load average, /api/health latency (250 ms).
MAIN_PID=$$
trap 'exit 143' TERM
( high=0
  while true; do
    v="$(docker stats --no-stream --format '{{.CPUPerc}}' "$GW" 2>/dev/null || true)"
    [ -n "$v" ] && echo "$(now_ms),$v" >> "$OUT/cpu.csv"
    l1="$(cut -d' ' -f1 /proc/loadavg)"; echo "$(now_ms),$l1" >> "$OUT/load.csv"
    if [ -n "${MT_ABORT_LOAD:-}" ] && awk -v a="$l1" -v b="$MT_ABORT_LOAD" 'BEGIN{exit !(a>b)}'; then
      high=$((high + 1)); [ $high -ge 3 ] && { echo "host load $l1 > $MT_ABORT_LOAD: aborting" >> "$OUT/ABORTED"; kill -TERM $MAIN_PID; exit 0; }
    else high=0; fi
    sleep 1
  done ) & CPU_PID=$!
docker rm -f "health-$SUFFIX" >/dev/null 2>&1 || true
docker run -d --name "health-$SUFFIX" --network "$NET" --cpus 0.25 --user "$(id -u):$(id -g)" -v "$OUT:/out" --entrypoint node "$IMAGE" -e "
const fs=require('fs');(async()=>{for(;;){const t0=Date.now();let ms;try{const r=await fetch('http://$GW:3000/api/health',{signal:AbortSignal.timeout(10000)});await r.text();ms=Date.now()-t0}catch{ms=10000}
fs.appendFileSync('/out/health.csv',t0+','+ms+'\\n');await new Promise(r=>setTimeout(r,250))}})()" >/dev/null

watch_on() { if [ "$WATCHERS" = on ]; then collect watch --on --interval 3 --frames 1; else collect watch --off; fi; }
phase() { echo "{\"name\":\"$1\",\"startMs\":$2,\"endMs\":$3}"; }
PHASES=()

log "phase off (${OFF_S}s)"
collect watch --off
T0=$(now_ms); sleep "$OFF_S"; PHASES+=("$(phase off "$T0" "$(now_ms)")")

log "phase idle (${IDLE_S}s): empty scene, watchers on"
HARNESS_SUFFIX=$SUFFIX HARNESS_IMAGE=$IMAGE "$HARNESS" publish entry "$CLIPS_DIR/entry-empty.mp4" loop >/dev/null
HARNESS_SUFFIX=$SUFFIX HARNESS_IMAGE=$IMAGE "$HARNESS" publish exit "$CLIPS_DIR/exit-empty.mp4" loop >/dev/null
sleep 3
watch_on
T0=$(now_ms)
docker run -d --name "$SSE" --network "$NET" --cpus 0.5 --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -v "$WT/tests/master:/app/tests/master:ro" -v "$OUT:/out" -e APP_URL="http://$GW:3000" -e OPERATOR_TOKEN=integration-operator-token \
  "$IMAGE" node --import tsx tests/master/baseline/collect.ts record --seconds "$IDLE_S" --poll-watch 1000 --out /out/sse-idle.jsonl >/dev/null
sleep "$IDLE_S"; PHASES+=("$(phase idle "$T0" "$(now_ms)")")
docker rm -f "$SSE" >/dev/null 2>&1 || true
collect watch --off

log "phase busy: passage sequence, published once"
HARNESS_SUFFIX=$SUFFIX HARNESS_IMAGE=$IMAGE "$HARNESS" stop-publish entry
HARNESS_SUFFIX=$SUFFIX HARNESS_IMAGE=$IMAGE "$HARNESS" stop-publish exit
sleep 2
DUR_S="$(node -e 'const d=require(process.argv[1]);console.log(Math.max(...d.clips.map(c=>c.durationS)))' "$CLIPS_DIR/clips.json")"
HARNESS_SUFFIX=$SUFFIX HARNESS_IMAGE=$IMAGE "$HARNESS" publish entry "$CLIPS_DIR/entry-sequence.mp4" once >/dev/null
HARNESS_SUFFIX=$SUFFIX HARNESS_IMAGE=$IMAGE "$HARNESS" publish exit "$CLIPS_DIR/exit-sequence.mp4" once >/dev/null
READY_ENTRY=""; READY_EXIT=""
for _ in $(seq 1 30); do
  READY_ENTRY="$(HARNESS_SUFFIX=$SUFFIX HARNESS_IMAGE=$IMAGE "$HARNESS" ready entry 2>/dev/null || true)"
  READY_EXIT="$(HARNESS_SUFFIX=$SUFFIX HARNESS_IMAGE=$IMAGE "$HARNESS" ready exit 2>/dev/null || true)"
  case "$READY_ENTRY$READY_EXIT" in *not-ready*|"") sleep 0.5 ;; *) break ;; esac
done
log "ready ENTRY=$READY_ENTRY EXIT=$READY_EXIT; sequence ${DUR_S}s"
watch_on
T0=$(now_ms)
REC_S=$(( ${DUR_S%.*} + 20 ))
docker run -d --name "$SSE" --network "$NET" --cpus 0.5 --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -v "$WT/tests/master:/app/tests/master:ro" -v "$OUT:/out" -e APP_URL="http://$GW:3000" -e OPERATOR_TOKEN=integration-operator-token \
  "$IMAGE" node --import tsx tests/master/baseline/collect.ts record --seconds "$REC_S" --poll-watch 1000 --out /out/sse-busy.jsonl >/dev/null
sleep "$REC_S"; PHASES+=("$(phase busy "$T0" "$(now_ms)")")
docker rm -f "$SSE" >/dev/null 2>&1 || true
collect watch --off
kill "$CPU_PID" 2>/dev/null || true; CPU_PID=""
docker rm -f "health-$SUFFIX" >/dev/null 2>&1 || true

( IFS=,; echo "[${PHASES[*]}]" ) > "$OUT/phases.json"
cat "$OUT/sse-idle.jsonl" "$OUT/sse-busy.jsonl" > "$OUT/sse.jsonl" 2>/dev/null || true
docker logs "$GW" > "$OUT/gateway.log" 2>&1
collect analyze --gateway-log /out/gateway.log --clips /clips/clips.json --state /out/state.json --ready "ENTRY=$READY_ENTRY,EXIT=$READY_EXIT" \
  --sse /out/sse.jsonl --cpu /out/cpu.csv --health /out/health.csv --load /out/load.csv --phases /out/phases.json --decisions "${MT_DECISIONS:-logs}" \
  --name "$NAME" --out "/out/$NAME.json" --md "/out/$NAME.md"
log "results in $OUT"
