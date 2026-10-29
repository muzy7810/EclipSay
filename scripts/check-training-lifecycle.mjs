import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { createServer } from "vite";

// Deterministic browser API doubles; these are not real microphone/provider tests.
function hookHarness(file, exportName, extra = {}) {
  const slots = [];
  let cursor = 0;
  let pendingEffects = [];
  const react = {
    useState(initial) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = typeof initial === "function" ? initial() : initial;
      return [slots[i], (value) => { slots[i] = typeof value === "function" ? value(slots[i]) : value; }];
    },
    useRef(value) { const i = cursor++; return slots[i] ??= { current: value }; },
    useMemo(fn, deps) {
      const i = cursor++;
      if (!slots[i] || deps.some((dep, n) => dep !== slots[i].deps[n])) slots[i] = { deps, value: fn() };
      return slots[i].value;
    },
    useCallback(fn, deps) { return react.useMemo(() => fn, deps); },
    useEffect(fn, deps) {
      const i = cursor++;
      if (!slots[i] || deps.some((dep, n) => dep !== slots[i].deps[n])) {
        pendingEffects.push(() => { slots[i]?.cleanup?.(); slots[i] = { deps, cleanup: fn() }; });
      }
    },
  };
  const copy = new Proxy({}, { get: (_, key) => key === "retryingStatus" ? () => "retrying" : String(key) });
  const exports = {};
  // This legacy suite exercises guest recording/local state. Account persistence
  // is tested separately by check-training-persistence and its real-DB suite.
  const modules = { "@/lib/training-client": { openTraining: async snapshot => snapshot, saveTrainingAnswer: async () => {}, completeTraining: async () => {} }, ...extra.modules, ...extra.moduleFactory?.(react) };
  const jsx = (type, props) => ({ type, props });
  const context = {
    exports, require: (id) => id === "react" ? react : id === "react/jsx-runtime" ? { jsx, jsxs: jsx, Fragment: "fragment" } : modules[id] ?? (id.includes("i18n") ? { getUi: () => ({ practice: copy }) } : undefined),
    Blob, AbortController, AbortSignal, performance, DOMException, URL: { createObjectURL: () => "blob:test", revokeObjectURL() {} },
    FormData, crypto, console: { info() {}, warn() {}, error() {} }, process: { env: { NODE_ENV: "production" } },
    window: { setTimeout, clearTimeout, setInterval, clearInterval, sessionStorage: { setItem() {} } },
    ...extra.globals,
  };
  const js = ts.transpileModule(readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  // Execute the real operation-key helper in the same simulated browser globals.
  const paidExports = {};
  const paidJs = ts.transpileModule(readFileSync("lib/paid-operation.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(paidJs, { ...context, exports: paidExports }, { filename: "lib/paid-operation.ts" });
  modules["@/lib/paid-operation"] = paidExports;
  vm.runInNewContext(js, context, { filename: file });
  return {
    render() { cursor = 0; const value = exports[exportName]("en"); pendingEffects.forEach((fn) => fn()); pendingEffects = []; return value; },
    unmount() { slots.forEach((slot) => slot?.cleanup?.()); },
  };
}

const checks = [];
const check = (name) => checks.push(name);
const deferred = () => { let resolve; const promise = new Promise((done) => { resolve = done; }); return { promise, resolve }; };

class FakeRecorder {
  static isTypeSupported() { return true; }
  static instances = [];
  state = "inactive";
  mimeType = "audio/webm";
  constructor() { FakeRecorder.instances.push(this); }
  start() { this.state = "recording"; }
  stop() {
    this.state = "inactive";
    const callback = this.onstop;
    this.ondataavailable?.({ data: new Blob(["recorded audio"]) });
    queueMicrotask(() => callback?.());
  }
}
let micRequests = 0;
let stoppedTracks = 0;
let permission = deferred();
const track = { stop() { stoppedTracks++; }, addEventListener(_name, callback) { this.ended = callback; } };
const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
const recorder = hookHarness("hooks/use-audio-recorder.ts", "useAudioRecorder", {
  globals: { navigator: { mediaDevices: { getUserMedia: () => { micRequests++; return permission.promise; } } }, MediaRecorder: FakeRecorder },
});
let audio = recorder.render();
const starting = audio.start();
assert.equal(await audio.start(), false);
assert.equal(micRequests, 1);
audio.reset(); permission.resolve(stream);
assert.equal(await starting, false);
assert.equal(stoppedTracks, 1);
check("permission deduplication; reset releases late microphone stream");
permission = deferred(); audio = recorder.render();
const ready = audio.start(); permission.resolve(stream); assert.equal(await ready, true);
audio = recorder.render();
const stopping = audio.stop(); assert.equal(audio.stop(), stopping);
const recorded = await stopping; assert.ok(recorded.blob.size > 0);
check("duplicate stop returns one promise and one audio blob");
permission = deferred(); audio = recorder.render();
const readyAgain = audio.start(); permission.resolve(stream); await readyAgain;
audio = recorder.render();
const staleStop = audio.stop(); audio.reset();
assert.equal(await staleStop, null);
await Promise.resolve(); assert.equal(recorder.render().audioBlob, null);
check("reset during stop prevents stale blob publication");
permission = deferred(); audio = recorder.render();
const interrupted = audio.start(); permission.resolve(stream); await interrupted;
track.ended();
assert.equal(recorder.render().recorderState, "idle");
assert.equal(recorder.render().microphoneState, "error");
audio = recorder.render(); audio.reset();
check("ended microphone track exits recording and reports interruption");
permission = deferred(); audio = recorder.render();
const unmountedStart = audio.start(); recorder.unmount(); permission.resolve(stream);
assert.equal(await unmountedStart, false);
check("unmount invalidates pending microphone acquisition");

for (const failure of ["NotAllowedError", "NotFoundError"]) {
  let allow = false;
  const recovery = hookHarness("hooks/use-audio-recorder.ts", "useAudioRecorder", {
    globals: {
      navigator: { mediaDevices: { getUserMedia: async () => {
        if (!allow) throw new DOMException("Test device failure", failure);
        return stream;
      } } },
      MediaRecorder: FakeRecorder,
    },
  });
  assert.equal(await recovery.render().start(), false);
  assert.equal(recovery.render().recorderState, "idle");
  assert.equal(recovery.render().microphoneState, failure === "NotAllowedError" ? "denied" : "error");
  allow = true;
  assert.equal(await recovery.render().start(), true);
  assert.equal(recovery.render().recorderState, "recording");
  await recovery.render().stop(); recovery.unmount();
  check(`${failure}: failed start returns idle and subsequent permission/device recovery records successfully`);
}

let fetchCount = 0;
const conversion = deferred();
const transcription = hookHarness("hooks/use-speech-transcription.ts", "useSpeechTranscription", {
  modules: { "@/lib/audio-to-wav": { supportsAudioConversion: () => true, convertAudioBlobToWav: () => conversion.promise } },
  globals: { fetch: async () => { fetchCount++; return { ok: true, json: async () => ({ transcript: "An English answer", timing: { source: "none" }, soePocEnabled: true }) }; } },
});
let speech = transcription.render();
const stale = speech.transcribe(new Blob(["audio"]), 1000);
speech.reset(); conversion.resolve(new Blob(["wav"])); await stale;
assert.equal(fetchCount, 0);
check("reset during conversion sends no transcription request");
speech = transcription.render();
const recognized = await speech.transcribe(new Blob(["wav"]), 1000, { preparedWav: true });
assert.equal(recognized.rawTranscript, "An English answer");
assert.equal(fetchCount, 1); transcription.unmount();
check("ordinary English transcription does not start the unused experimental evaluation, even if the server flag is enabled");

let retryResume;
let attempts = 0;
const retryHook = hookHarness("hooks/use-speech-transcription.ts", "useSpeechTranscription", {
  modules: { "@/lib/audio-to-wav": { supportsAudioConversion: () => true } },
  globals: {
    window: { setTimeout: (fn, ms) => ms === 700 ? (retryResume = fn, -1) : setTimeout(fn, ms), clearTimeout },
    fetch: async () => { attempts++; return { ok: false, status: 409, json: async () => ({ error: "Reservation in progress", retryable: true }) }; },
  },
});
const retryState = retryHook.render();
const retryTask = retryState.transcribe(new Blob(["wav"]), 1000, { preparedWav: true });
await new Promise((done) => setTimeout(done, 0));
assert.ok(retryResume); retryState.reset(); retryResume(); await retryTask;
assert.equal(attempts, 1); retryHook.unmount();
check("cancel during retry backoff prevents the next network request");

let networkAttempts = 0;
const networkHook = hookHarness("hooks/use-speech-transcription.ts", "useSpeechTranscription", {
  modules: { "@/lib/audio-to-wav": { supportsAudioConversion: () => true } },
  globals: { fetch: async () => { networkAttempts++;throw new TypeError("Network unavailable"); } },
});
assert.equal(await networkHook.render().transcribe(new Blob(["wav"]), 1000, { preparedWav: true }), false);
assert.equal(networkAttempts, 1);networkHook.unmount();
check("unknown network result does not automatically dispatch another paid request");

let terminalAttempts = 0;
const terminalHook = hookHarness("hooks/use-speech-transcription.ts", "useSpeechTranscription", {
  modules: { "@/lib/audio-to-wav": { supportsAudioConversion: () => true } },
  globals: { fetch: async () => { terminalAttempts++; return { ok: false, status: 503, json: async () => ({ error: "Not configured", retryable: false }) }; } },
});
assert.equal(await terminalHook.render().transcribe(new Blob(["wav"]), 1000, { preparedWav: true }), false);
assert.equal(terminalAttempts, 1);
terminalHook.unmount();
check("explicit non-retryable service errors do not waste time on automatic retries");

for (const malformed of [false, true]) {
  let recover = false;
  let requests = 0;
  const recovery = hookHarness("hooks/use-speech-transcription.ts", "useSpeechTranscription", {
    modules: { "@/lib/audio-to-wav": { supportsAudioConversion: () => true } },
    globals: { fetch: async () => {
      requests++;
      if (recover) return { ok: true, json: async () => ({ transcript: "Recovered answer" }) };
      return { ok: false, status: 400, json: async () => {
        if (malformed) throw new SyntaxError("Invalid JSON");
        return { error: "Test failure", retryable: false };
      } };
    } },
  });
  assert.equal(await recovery.render().transcribe(new Blob(["wav"]), 1000, { preparedWav: true }), false);
  assert.equal(recovery.render().isTranscribing, false);
  assert.ok(recovery.render().errorMessage);
  recover = true;
  const result = await recovery.render().transcribe(new Blob(["wav"]), 1000, { preparedWav: true });
  assert.equal(result.rawTranscript, "Recovered answer");
  assert.equal(recovery.render().errorMessage, "");
  assert.equal(recovery.render().isTranscribing, false);
  assert.equal(requests, 2);
  recovery.unmount();
  check(`${malformed ? "malformed JSON" : "service failure"}: loading clears and manual retry recovers with current transcript`);
}

const server = await createServer({ configFile: false, root: process.cwd(), server: { middlewareMode: true, hmr: false } });
try {
  const { PracticeOperationScope } = await server.ssrLoadModule("/lib/practice-operation.ts");
  const scope = new PracticeOperationScope();
  const first = scope.begin(); assert.equal(scope.begin(), null); scope.cancel();
  assert.ok(first.signal.aborted); assert.equal(first.isCurrent(), false);
  const second = scope.begin(); first.finish(); assert.ok(second.isCurrent()); second.finish();
  scope.close(); assert.equal(scope.begin(), null); scope.activate(); scope.begin().finish();
  const timeout = scope.begin(1); await new Promise((done) => setTimeout(done, 5));
  assert.ok(timeout.signal.aborted); assert.ok(timeout.isCurrent()); timeout.finish();
  check("operation deduplication, stale completion, unmount, remount and timeout");

  const { createSession, saveSession, loadSession, createRetrySession, getModeConfig } = await server.ssrLoadModule("/lib/practice-session.ts");
  const { createIeltsSession, saveIeltsSession, loadIeltsSession } = await server.ssrLoadModule("/lib/ielts/session.ts");
  const { getIeltsTiming, advanceIeltsSession } = await server.ssrLoadModule("/lib/ielts/flow.ts");
  const storage = new Map();
  globalThis.window = { sessionStorage: { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) }, localStorage: { getItem: () => null, setItem() {} } };
  for (const language of ["zh", "en"]) for (const mode of ["impromptu", "concept", "defense", "speech"]) {
    const session = createSession(mode, undefined, language);
    saveSession(session); const loaded = loadSession();
    assert.equal(loaded.trainingLanguage, language); assert.equal(loaded.turns[0].question, session.turns[0].question);
    if (["concept", "impromptu"].includes(mode)) assert.equal(loaded.followUpCount, 0);
    if (mode === "defense") assert.equal(loaded.followUpCount, 5);
    assert.equal(createRetrySession(loaded).trainingLanguage, language);
    if (mode === "speech") {
      saveSession({ ...loaded, stage: "complete", followUpCount: 0, turns: [{ ...loaded.turns[0], answer: "Completed without optional questions." }] });
      assert.equal(loadSession().followUpCount, 0);
    }
    check(`${language}/${mode}: language, question, retry and follow-up policy`);
  }
  assert.equal(getModeConfig("concept").preparationType, "research");
  assert.deepEqual([1, 2, 3].map((part) => getIeltsTiming(part).answerSeconds), [30, 120, 60]);
  for (const scope of ["part1", "part2", "part3", "full_mock"]) {
    let session = createIeltsSession(scope);
    const original = session.turns.map((turn) => turn.questionId);
    assert.throws(() => advanceIeltsSession(session, session.turns));
    const parts = session.turns.map((turn) => turn.part);
    if (scope === "full_mock") { assert.deepEqual(parts, [1, 1, 1, 1, 1, 1, 2, 3, 3, 3]); assert.equal(session.turns[6].topicId, session.turns[7].topicId); }
    for (let i = 0; i < original.length; i++) {
      const turns = session.turns.map((turn, index) => index === i ? { ...turn, answer: `Answer ${i}`, deliveryObservation: { rawTranscript: `Raw ${i}`, recordingDurationMs: 20_000 } } : turn);
      session = advanceIeltsSession(session, turns); saveIeltsSession(session); session = loadIeltsSession();
      assert.ok(session); assert.equal(session.currentQuestionIndex, i + 1);
      if (session.phase !== "complete") assert.equal(session.currentPart, parts[i + 1]);
    }
    assert.equal(session.phase, "complete");
    assert.deepEqual(session.turns.map((turn) => turn.questionId), original);
    assert.ok(session.turns.every((turn, i) => turn.answer === `Answer ${i}` && turn.deliveryObservation.rawTranscript === `Raw ${i}`));
    assert.throws(() => advanceIeltsSession(session, session.turns));
    check(`IELTS/${scope}: question association, part transitions, complete records and no over-advance`);
  }

  // Execute the actual IELTS page handlers with fake browser/provider boundaries.
  const questionModule = await server.ssrLoadModule("/lib/ielts/questions.ts");
  const sessionModule = await server.ssrLoadModule("/lib/ielts/session.ts");
  const flowModule = await server.ssrLoadModule("/lib/ielts/flow.ts");
  const pageScope = new PracticeOperationScope();
  let calls = 0;
  let asrCalls = 0;
  let pronunciationGate = null;
  const navigation = [];
  let currentSession = createIeltsSession("full_mock");
  const page = hookHarness("app/ielts/practice/page.tsx", "default", {
    modules: {
      "next/link": { default: "a" },
      "next/navigation": { useRouter: () => router },
      "lucide-react": new Proxy({}, { get: (_, key) => String(key) }),
      "@/components/ui/button": { Button: "button" },
      "@/components/training/presentation": { IeltsCueCard: "cue", TrainingPreparation: "preparation", TrainingPromptTitle: "title" },
      "@/hooks/use-practice-operation": { usePracticeOperation: () => pageScope },
      "@/lib/audio-to-wav": { convertAudioBlobToWav: async (blob) => blob },
      "@/lib/ielts/questions": questionModule,
      "@/lib/ielts/flow": flowModule,
      "@/lib/ielts/session": { ...sessionModule, loadIeltsSession: () => currentSession, saveIeltsSession: (value) => { currentSession = value; } },
    },
    moduleFactory: (react) => ({
      "@/hooks/use-audio-recorder": { useAudioRecorder: () => {
        const [state, setState] = react.useState("idle");
        return { audioUrl: "blob:test", errorMessage: "", recorderState: state,
          start: async () => { setState("recording"); return true; },
          stop: async () => { setState("recorded"); return { blob: new Blob(["audio"]), durationMs: 25_000 }; },
          reset: () => setState("idle"),
        };
      } },
      "@/hooks/use-speech-transcription": { useSpeechTranscription: () => ({
        reset() {}, transcribe: async () => ({ rawTranscript: `English answer ${asrCalls++}`, timing: { source: "none" } }),
      }) },
    }),
    globals: { fetch: async () => { calls++; if (pronunciationGate) await pronunciationGate.promise; return { ok: true, json: async () => ({ durationSeconds: 25, result: { PronAccuracy: 80, PronFluency: 75, SuggestedScore: 78, Words: [] } }) }; } },
  });
  const router = { push: (url) => navigation.push(url), replace: (url) => navigation.push(url) };
  const flatten = (node) => Array.isArray(node) ? node.flatMap(flatten) : node && typeof node === "object" ? [node, ...flatten(node.props?.children)] : [];
  const textOf = (node) => Array.isArray(node) ? node.map(textOf).join("") : typeof node === "string" ? node : node && typeof node === "object" ? textOf(node.props?.children) : "";
  const button = (tree, label) => {
    const target = flatten(tree).find((node) => node.type === "button" && textOf(node).includes(label));
    assert.ok(target, `Missing button: ${label}; ${textOf(tree)}`); return target.props.onClick;
  };
  page.render(); await new Promise((done) => setTimeout(done, 5));
  for (let i = 0; i < 10; i++) {
    if (i === 0) pronunciationGate = deferred();
    let tree = page.render();
    button(tree, "提前开始录音")();
    await new Promise((done) => setTimeout(done, 0)); tree = page.render();
    button(tree, "结束录音")(); button(tree, "结束录音")();
    // Drain the awaited stop/conversion/transcription/provider callbacks.
    await new Promise((done) => setTimeout(done, 0)); tree = page.render();
    if (i === 0) {
      assert.ok(textOf(tree).includes("文字已就绪"), "Transcript must be visible before pronunciation resolves");
      const pendingButton = flatten(tree).find((node) => node.type === "button" && textOf(node).includes("正在分析…"));
      assert.equal(pendingButton.props.disabled, true);
      pendingButton.props.onClick();
      assert.equal(currentSession.currentQuestionIndex, 0, "Do not submit without the pending pronunciation result");
      pronunciationGate.resolve(); pronunciationGate = null;
      await new Promise((done) => setTimeout(done, 0)); tree = page.render();
    }
    const confirm = button(tree, i === 9 ? "完成并查看评分" : "确认并继续");
    confirm(); confirm();
    await new Promise((done) => setTimeout(done, 0));
    assert.equal(currentSession.currentQuestionIndex, i + 1, "Duplicate confirmation skipped a question");
    assert.equal(currentSession.turns[i].deliveryObservation.rawTranscript, `English answer ${i}`);
    assert.equal(currentSession.turns[i].soe.segments[0].pronAccuracy, 80);
  }
  assert.equal(asrCalls, 10); assert.equal(calls, 10);
  assert.equal(currentSession.phase, "complete"); assert.deepEqual(navigation, ["/ielts/result"]);
  page.unmount(); pageScope.close();
  check("actual IELTS page handlers: 10 recordings, 10 ASR/SOE pairs, duplicate stop/confirm, part transitions and final navigation (simulated providers)");
  check("IELTS transcript is editable before evaluation completes; early confirmation cannot discard pronunciation");

  const practiceModule = await server.ssrLoadModule("/lib/practice-session.ts");
  const i18n = await server.ssrLoadModule("/lib/i18n.ts");
  for (const language of ["zh", "en"]) for (const mode of ["impromptu", "concept", "defense", "speech"]) {
    const original = createSession(mode, undefined, language);
    // Exercise the configured maximum rather than relying on a random speech
    // card, which often has no Q&A and hid the missing third fallback template.
    if (mode === "speech") {
      original.followUpCount = 3;
      original.turns[0].task = { ...original.turns[0].task, interactionMode: "qa", maxFollowUps: 3 };
    }
    saveSession(original);
    const scope = new PracticeOperationScope();
    let followUps = 0;
    let recognizedCount = 0;
    const destinations = [];
    const generic = hookHarness("app/practice/page.tsx", "default", {
      modules: {
        "lucide-react": new Proxy({}, { get: (_, key) => String(key) }),
        "@/components/ui/button": { Button: "button" },
        "@/components/training/presentation": new Proxy({}, { get: (_, key) => String(key) }),
        "@/hooks/use-practice-operation": { usePracticeOperation: () => scope },
        "@/lib/i18n": i18n,
        "@/lib/frameworks": { getFramework: () => undefined },
        "@/lib/frameworks/basic-english": { getBasicFrameworkCopy: () => undefined },
        "@/lib/practice-session": practiceModule,
      },
      moduleFactory: (react) => ({
        "@/hooks/use-audio-recorder": { useAudioRecorder: () => {
          const [state, setState] = react.useState("idle");
          return { audioBlob: new Blob(["audio"]), audioUrl: "blob:test", errorMessage: "", microphoneState: "granted", recorderState: state,
            start: async () => { setState("recording"); return true; },
            stop: async () => { setState("recorded"); return { blob: new Blob(["audio"]), durationMs: 25_000 }; }, reset: () => setState("idle") };
        } },
        "@/hooks/use-speech-transcription": { useSpeechTranscription: () => {
          const [transcript, setTranscript] = react.useState("");
          return { transcript, transcriptionResult: { rawTranscript: transcript, timing: { source: "none" } }, errorMessage: "", isSupported: true, statusMessage: "",
            reset: () => setTranscript(""), setTranscript,
            transcribe: async () => { setTranscript(`Answer ${recognizedCount++}`); return true; } };
        } },
      }),
      globals: {
        window: { ...globalThis.window, setTimeout, clearTimeout, setInterval, clearInterval, location: { assign: (url) => destinations.push(url) } },
        fetch: async () => { followUps++; return { ok: true, json: async () => ({ question: `Follow-up ${followUps}` }) }; },
      },
    });
    generic.render(); await new Promise((done) => setTimeout(done, 0));
    const copy = i18n.getUi(language).practice;
    if (language === "zh" && mode === "concept") {
      const previousSetItem = globalThis.window.sessionStorage.setItem;
      globalThis.window.sessionStorage.setItem = () => { throw new DOMException("Full", "QuotaExceededError"); };
      try {
        await button(generic.render(), copy.changeConcept)();
        // The real JSX click handler intentionally returns void.
        await new Promise((done) => setTimeout(done, 10));
        assert.match(textOf(generic.render()), /新题目保存失败/);
        assert.equal(loadSession().turns[0].question, original.turns[0].question);
      } finally { globalThis.window.sessionStorage.setItem = previousSetItem; }
      check("question change with full session storage stays on the original question and shows a retryable message");
    }
    for (let i = 0; i <= original.followUpCount; i++) {
      let tree = generic.render();
      await button(tree, i === 0 ? i18n.getModeCopy(mode, language).answerLabel : copy.answerFollowUp)();
      tree = generic.render();
      const stop = button(tree, copy.endAnswer); await Promise.all([stop(), stop()]); tree = generic.render();
      const confirm = button(tree, copy.confirmContinue); await Promise.all([confirm(), confirm()]);
      assert.equal(loadSession().turns[i].answer, `Answer ${i}`);
      assert.equal(loadSession().turns[i].deliveryObservation.rawTranscript, `Answer ${i}`);
    }
    assert.equal(followUps, original.followUpCount); assert.equal(recognizedCount, original.followUpCount + 1);
    assert.deepEqual(destinations, ["/feedback"]); assert.equal(loadSession().stage, "complete");
    generic.unmount(); scope.close();
    check(`actual ${language}/${mode} page handlers: recording, transcript association, duplicate stop/confirm, configured follow-ups and feedback navigation (simulated providers)`);
  }
} finally { await server.close(); }
console.log(JSON.stringify({ passed: checks.length, checks, limitation: "Browser APIs are simulated. No real recording or provider call in this script." }, null, 2));
