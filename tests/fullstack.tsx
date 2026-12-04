import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { JSDOM } from 'jsdom';

async function main() {
 const dir=await mkdtemp(path.join(os.tmpdir(),'schedule-ui-'));
 const port=40000+Math.floor(Math.random()*1000);
 const server=spawn(process.execPath,['server/index.mjs'],{env:{...process.env,PORT:String(port),DATA_DIR:dir,ADMIN_LOGIN:'test',ADMIN_PASSWORD:'long-test-password'},stdio:['ignore','pipe','pipe']});
 try {
  let output=''; while(!output.includes('запущен')) {const [chunk]=await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw new Error('server exited')})]);output+=String(chunk);}
  const dom=new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>',{url:`http://127.0.0.1:${port}/`,pretendToBeVisual:true});
  const w=dom.window;
  for (const [key,value] of Object.entries({window:w,document:w.document,navigator:w.navigator,localStorage:w.localStorage,sessionStorage:w.sessionStorage,HTMLElement:w.HTMLElement,Node:w.Node,Element:w.Element,Event:w.Event,IS_REACT_ACT_ENVIRONMENT:true})) Object.defineProperty(globalThis,key,{value,configurable:true,writable:true});
  const realFetch=globalThis.fetch;
  // Native Node fetch does not store cookies, reproducing blocked third-party cookies.
  globalThis.fetch=((url: string | URL | Request, options?: RequestInit)=>realFetch(new URL(String(url), w.location.href),options)) as typeof fetch;
  const React=await import('react'); const {act}=React; const {createRoot}=await import('react-dom/client');
  const {ServerApp}=await import('../src/components/ServerApp.tsx'); const {UIProvider}=await import('../src/store/ui.tsx');
  const root=createRoot(document.getElementById('root')!);
  async function waitFor(predicate:()=>boolean, label:string) { for(let i=0;i<100;i++){await act(async()=>{await new Promise(r=>setTimeout(r,30));}); if(predicate()) return;} throw new Error('Timeout: '+label); }
  await act(async()=>root.render(React.createElement(UIProvider,null,React.createElement(ServerApp))));
  await waitFor(()=>Boolean(document.querySelector('input[autocomplete="username"]')),'login');
  function setInput(el:HTMLInputElement,value:string) { Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype,'value')!.set!.call(el,value); el.dispatchEvent(new w.Event('input',{bubbles:true})); }
  await act(async()=>{setInput(document.querySelector('input[autocomplete="username"]')!,'test');setInput(document.querySelector('input[autocomplete="current-password"]')!,'long-test-password');});
  await act(async()=>document.querySelector('form')!.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true})));
  await waitFor(()=>document.body.textContent?.includes('Начнём с классов') === true,'onboarding after login without cookies');
  const openDict=Array.from(document.querySelectorAll('button')).find(b=>b.textContent?.includes('Открыть справочники'));assert.ok(openDict);
  await act(async()=>openDict.dispatchEvent(new w.MouseEvent('click',{bubbles:true})));
  const classInput=document.querySelector('input[placeholder*="Название класса"]') as HTMLInputElement;assert.ok(classInput);
  await act(async()=>setInput(classInput,'5А'));
  await act(async()=>classInput.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',bubbles:true})));
  const close=document.querySelector('[role="dialog"] button[aria-label="Закрыть"]');assert.ok(close);
  await act(async()=>close.dispatchEvent(new w.MouseEvent('click',{bubbles:true})));
  await waitFor(()=>Boolean(document.querySelector('[data-board-cell]')),'board after adding a class');
  assert.ok(sessionStorage.getItem('schedule.session'));
  const token=sessionStorage.getItem('schedule.session');
  const headers={authorization:`Bearer ${token}`};
  let response=await realFetch(`http://127.0.0.1:${port}/api/state`,{headers}); let saved=await response.json(); const before=saved.state.lessons.length;
  const add=Array.from(document.querySelectorAll('button')).find(b=>b.textContent?.includes('+ Добавить'));assert.ok(add,'empty cell button');
  await act(async()=>add.dispatchEvent(new w.MouseEvent('click',{bubbles:true})));
  assert.ok(document.querySelector('[role="dialog"]'),'editor opens');
  const save=Array.from(document.querySelectorAll('[role="dialog"] button')).find(b=>b.textContent?.trim()==='Сохранить');assert.ok(save);
  await act(async()=>save.dispatchEvent(new w.MouseEvent('click',{bubbles:true})));
  await waitFor(()=>!document.querySelector('[role="dialog"]'),'editor closes');
  for(let i=0;i<100;i++){response=await realFetch(`http://127.0.0.1:${port}/api/state`,{headers});saved=await response.json();if(saved.state.lessons.length===before+1)break;await new Promise(r=>setTimeout(r,30));}
  assert.equal(saved.state.lessons.length,before+1,'new lesson saved to database');
  await act(async()=>root.unmount());
  const root2=createRoot(document.getElementById('root')!);
  await act(async()=>root2.render(React.createElement(UIProvider,null,React.createElement(ServerApp))));
  await waitFor(()=>Boolean(document.querySelector('[data-board-cell]')),'reload restores session');
  assert.equal(document.querySelectorAll('.lesson-card').length>0,true);
  await act(async()=>root2.unmount());w.close();globalThis.fetch=realFetch;
  console.log('[PASS] Вход без cookies → доска → создание урока → SQLite → повторное открытие');
 } finally {server.kill();await once(server,'exit');await rm(dir,{recursive:true,force:true});}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
