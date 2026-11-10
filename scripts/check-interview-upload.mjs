import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';

// Exercise the actual page's effects and render tree with controlled hooks and
// identity promises. No browser, live accounts, database or model is used.
const hooks = [], effects = [], listeners = new Map(), visibilityListeners = new Map();
let cursor = 0, owner = 'owner-a', pendingOwner = null, tree;
const state = {
  useState(initial) { const index = cursor++; hooks[index] ??= { value: initial }; return [hooks[index].value, value => { hooks[index].value = typeof value === 'function' ? value(hooks[index].value) : value; }]; },
  useRef(initial) { const index = cursor++; hooks[index] ??= { current: initial }; return hooks[index]; },
  useEffect(effect, deps) { const index = cursor++, previous = hooks[index]; if (!previous || deps.some((value, i) => !Object.is(value, previous.deps[i]))) { hooks[index] = { deps }; effects.push(() => { previous?.cleanup?.(); hooks[index].cleanup = effect(); }); } },
  trainingOwner: async () => pendingOwner ? pendingOwner : owner,
};
globalThis.__interviewUploadTest = state;
const add = target => (name, handler) => { if (!target.has(name)) target.set(name, new Set()); target.get(name).add(handler); };
const remove = target => (name, handler) => target.get(name)?.delete(handler);
const values = new Map();
globalThis.sessionStorage = { get length() { return values.size; }, key: i => [...values.keys()][i] ?? null, getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, v), removeItem: k => values.delete(k) };
globalThis.location = { search: '?path=resume&language=zh' };
globalThis.window = { addEventListener: add(listeners), removeEventListener: remove(listeners) };
globalThis.document = { visibilityState: 'visible', addEventListener: add(visibilityListeners), removeEventListener: remove(visibilityListeners) };
const server = await createServer({ configFile: false, root: process.cwd(), cacheDir: 'artifacts/resume-upload-fix-20261107/vite', resolve: { alias: { '@': process.cwd() } }, server: { middlewareMode: true, hmr: false }, plugins: [{ name: 'interview-effect-harness', enforce: 'pre',
  transform(code, id) {
    if (id.replaceAll('\\', '/').endsWith('/lib/training-client.ts')) return code.replace(/export async function trainingOwner\(\): Promise<string \| null> \{[^}]+\}/, 'export const trainingOwner=globalThis.__interviewUploadTest.trainingOwner;');
    if (!id.replaceAll('\\', '/').endsWith('/app/interview/page.tsx')) return;
    return code.replace(/import \{ useEffect, useRef, useState \} from 'react';/, 'const {useEffect,useRef,useState}=globalThis.__interviewUploadTest;')
      .replace('import { useRouter } from "next/navigation";', 'const useRouter=()=>({push(){}});')
      .replace("import { useTrainingLeave } from '@/hooks/use-training-leave';", 'const useTrainingLeave=()=>{};')
      .replace("import Link from 'next/link';", "const Link='a';")
      .replace("import { Button } from '@/components/ui/button';", "const Button='button';")
      .replace("import { FileUpload } from '@/components/ui/file-upload';", "const FileUpload='file-upload';")
      .replace(/import \{ activateTraining, trainingOwner, trainingRequest, type TrainingDetail \} from '@\/lib\/training-client';/, "const {trainingOwner}=globalThis.__interviewUploadTest; const activateTraining=()=>{},trainingRequest=()=>{};");
  },
}] });
const checks = [];
function walk(node, hidden = false, path = 'root') {
  if (Array.isArray(node)) return node.flatMap((item, i) => walk(item, hidden, `${path}/${i}`));
  if (!node || typeof node !== 'object' || !node.props) return [];
  const item = { node, hidden: hidden || !!node.props.hidden, path: `${path}:${node.key ?? ''}` };
  return [item, ...walk(node.props.children, item.hidden, item.path)];
}
const find = predicate => walk(tree).find(item => predicate(item.node));
const upload = () => find(node => node.type === 'file-upload' && node.props.title === '上传简历');
function render() { cursor = 0; tree = Page(); while (effects.length) effects.shift()(); }
async function settle() { await new Promise(resolve => setTimeout(resolve, 20)); render(); }
function emit(target, name) { for (const listener of target.get(name) ?? []) listener(); render(); }
const select = file => { upload().node.props.onChange({ target: { files: file ? [file] : [], value: '' } }); render(); };
let Page;
try {
  // Only the read-only profile list is needed by identity initialization.
  globalThis.fetch = async () => Response.json({ data: [] });
  Page = (await server.ssrLoadModule('/app/interview/page.tsx')).default;
  render(); await settle(); await settle();
  assert.ok(upload() && !upload().hidden);
  const originalPath = upload().path;
  document.visibilityState = 'hidden'; emit(visibilityListeners, 'visibilitychange');
  assert.ok(upload(), 'Opening a system file picker must not unmount the resume input');
  assert.equal(upload().path, originalPath); assert.equal(upload().hidden, false);
  checks.push('picker-focus-loss-keeps-verified-input-mounted-and-visible');
  const selected = new File(['synthetic'], 'selected.docx');
  select(selected);
  let release; pendingOwner = new Promise(resolve => { release = resolve; });
  document.visibilityState = 'visible'; emit(visibilityListeners, 'visibilitychange'); emit(listeners, 'focus');
  assert.equal(upload().node.props.fileName, selected.name); assert.equal(upload().hidden, false);
  release(owner); pendingOwner = null; await settle(); await settle();
  assert.equal(upload().hidden, false); assert.equal(upload().path, originalPath);
  assert.equal(upload().node.props.fileName, selected.name);
  assert.equal(find(node => node.type === 'button' && node.props.children === '继续，选择面试方向').node.props.disabled, false);
  checks.push('late-picker-change-survives-overlapping-same-owner-checks');
  select(undefined); assert.equal(upload().node.props.fileName, selected.name);
  select(new File(['pdf'], 'replacement.pdf')); assert.equal(upload().node.props.fileName, 'replacement.pdf');
  select(new File(['invalid'], 'invalid.txt')); assert.equal(upload().node.props.fileName, undefined); assert.equal(upload().node.props.error, true);
  select(new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'oversize.pdf')); assert.equal(upload().node.props.fileName, undefined);
  select(selected); find(node => node.type === 'button' && node.props.children === '取消文件，使用文本').node.props.onClick(); render();
  assert.equal(upload().node.props.fileName, undefined); select(selected); assert.equal(upload().node.props.fileName, selected.name);
  checks.push('cancel-replace-invalid-oversize-clear-and-reselect');
  owner = 'owner-b'; emit(listeners, 'focus'); await settle(); await settle();
  assert.equal(upload().node.props.fileName, undefined); assert.notEqual(upload().path, originalPath);
  checks.push('account-change-clears-file-and-remounts-owner-bound-input');
  owner = null; emit(listeners, 'focus'); await settle(); await settle();
  assert.equal(upload().hidden, true); assert.equal(upload().node.props.fileName, undefined);
  checks.push('signed-out-material-stays-hidden');
  console.log(JSON.stringify({ passed: true, checks, paidCalls: 0 }));
  mkdirSync('artifacts/resume-upload-fix-20261107', { recursive: true });
  writeFileSync('artifacts/resume-upload-fix-20261107/lifecycle.json', JSON.stringify({ passed: true, checks, boundary: 'Actual page render/effects with controlled hooks, identity, storage and fetch; not a native OS picker test.', paidCalls: 0 }, null, 2));
} finally {
  for (const hook of hooks) hook?.cleanup?.();
  await server.close();
}
