/** workerPark: retire a possibly-busy worker without terminate() mid native call (06/12/2026 abort). */
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { MAX_PARKED_PER_OWNER, parkWorker, parkedWorkers, resetParkedWorkers } from "../src/server/workerPark";

class W extends EventEmitter {
  sent: any[] = [];
  terminated = 0;
  closed = false;
  postMessage(m: any) {
    if (this.closed) throw new Error("port closed");
    this.sent.push(m);
  }
  terminate() {
    this.terminated += 1;
    return Promise.resolve(0);
  }
}

describe("workerPark", () => {
  beforeEach(() => resetParkedWorkers());

  it("asks the worker to stop and terminates it only after `stopped`", () => {
    const w = new W();
    let released = 0;
    parkWorker("o", w, { sendStop: true, onReleased: () => released++ });
    assert.deepEqual(w.sent, [{ type: "stop" }]);
    assert.equal(parkedWorkers("o"), 1);
    w.emit("message", { type: "stats" });
    w.emit("message", { type: "frame-done" });
    assert.equal(w.terminated, 0, "other messages do not mean idle");
    w.emit("message", { type: "stopped" });
    assert.equal(w.terminated, 1);
    assert.equal(parkedWorkers("o"), 0);
    assert.equal(released, 1);
    w.emit("message", { type: "stopped" });
    w.emit("exit", 0);
    assert.equal(w.terminated, 1, "released once");
    assert.equal(released, 1);
  });

  it("a parked worker that exits by itself is forgotten without terminate()", () => {
    const w = new W();
    parkWorker("o", w, { sendStop: false });
    assert.equal(w.sent.length, 0);
    w.emit("exit", 1);
    assert.equal(w.terminated, 0);
    assert.equal(parkedWorkers(), 0);
  });

  it("a closed port means the thread is gone: released at once", () => {
    const w = new W();
    w.closed = true;
    parkWorker("o", w, { sendStop: true });
    assert.equal(parkedWorkers("o"), 0);
    assert.equal(w.terminated, 0);
  });

  it("counts per owner; an error event does not throw", () => {
    parkWorker("a", new W(), { sendStop: true });
    parkWorker("a", new W(), { sendStop: true });
    const b = new W();
    parkWorker("b", b, { sendStop: true });
    assert.equal(parkedWorkers("a"), 2);
    assert.equal(parkedWorkers(), 3);
    assert.doesNotThrow(() => b.emit("error", new Error("boom")));
    assert.equal(MAX_PARKED_PER_OWNER, 1);
  });
});
