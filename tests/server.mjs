import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
const dir=await mkdtemp(path.join(os.tmpdir(),'schedule-test-'));
const port=39000+Math.floor(Math.random()*1000);
let server;
async function start(){
 server=spawn(process.execPath,['server/index.mjs'],{env:{...process.env,DATA_DIR:dir,PORT:String(port),ADMIN_LOGIN:'test',ADMIN_PASSWORD:'long-test-password'},stdio:['ignore','pipe','pipe']});
 const [chunk]=await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('server exited')})]);
 if (!String(chunk).includes('запущен')) await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('server exited')})]);
}
async function stop(){server.kill(); await once(server,'exit');}
const url=`http://127.0.0.1:${port}`;
const request=(p,opts={})=>fetch(url+p,opts);
try {
 await start();
 assert.equal((await request('/api/state')).status,401);
 assert.equal((await request('/api/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({login:'test',password:'wrong'})})).status,401);
 const login=await request('/api/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({login:'test',password:'long-test-password'})});
 assert.equal(login.status,200); const cookie=login.headers.get('set-cookie').split(';')[0];
 const headers={'content-type':'application/json',cookie};
 const adminData=await login.json();assert.equal(adminData.role,'admin');
 let created=await request('/api/users',{method:'POST',headers,body:JSON.stringify({login:'teacher',password:'teacher-password'})});assert.equal(created.status,201);
 const teacherLogin=await request('/api/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({login:'teacher',password:'teacher-password'})});assert.equal(teacherLogin.status,200);
 const teacherCookie=teacherLogin.headers.get('set-cookie').split(';')[0];const teacherHeaders={'content-type':'application/json',cookie:teacherCookie};
 assert.equal((await request('/api/users',{headers:teacherHeaders})).status,403);
 // Редактирование собственного профиля (имя, должность, био, смена логина с подтверждением пароля)
 const profileUpdate=await request('/api/profile',{method:'PUT',headers:teacherHeaders,body:JSON.stringify({displayName:'Иванова М.П.',position:'Завуч',bio:'Кабинет 204',newLogin:'teacher_updated',currentPassword:'teacher-password'})});
 assert.equal(profileUpdate.status,200);
 const profileData=await profileUpdate.json();
 assert.equal(profileData.login,'teacher_updated');
 assert.equal(profileData.displayName,'Иванова М.П.');
 assert.equal(profileData.position,'Завуч');
 assert.equal((await request('/api/password',{method:'POST',headers:teacherHeaders,body:JSON.stringify({current:'teacher-password',password:'new-teacher-password'})})).status,200);
 const users=await (await request('/api/users',{headers})).json();const teacher=users.find(u=>u.login==='teacher_updated');assert.ok(teacher);
 assert.equal((await request(`/api/users/${teacher.id}`,{method:'DELETE',headers})).status,200);
 assert.equal((await request('/api/state',{headers:teacherHeaders})).status,401);

 const state={meta:{schoolName:'Гимназия',academicYear:'2026/2027'},schoolDays:5,lessons:[{id:'a',day:0,slotId:'s',classGroupId:'c',subjectId:'p',teacherId:'',classroomId:'',note:'',mergedWithId:null}],classGroups:[{id:'c',name:'5А',shiftId:'shift',order:0}],subjects:[{id:'p',name:'Математика',shortName:'Мат'}],slots:[{id:'s',shiftId:'shift',position:1,start:'08:30',end:'09:15'}],teachers:[],classrooms:[],shifts:[{id:'shift',name:'Первая',order:0}],acknowledged:[]};
 let r=await request('/api/state',{method:'PUT',headers,body:JSON.stringify({version:0,state})});assert.equal(r.status,200);
 state.lessons[0].cancelledDates=['2026-12-07'];
 r=await request('/api/state',{method:'PUT',headers,body:JSON.stringify({version:1,state})});assert.equal(r.status,200);
 r=await request('/api/state',{method:'PUT',headers,body:JSON.stringify({version:1,state})});assert.equal(r.status,409);
 const invalid=structuredClone(state);invalid.lessons.push({...invalid.lessons[0],id:'duplicate'});r=await request('/api/state',{method:'PUT',headers,body:JSON.stringify({version:2,state:invalid})});assert.equal(r.status,400);
 r=await request('/api/state',{method:'PUT',headers:{...headers,origin:'https://evil.example'},body:'{}'});assert.equal(r.status,403);
 let events=await (await request('/api/events',{headers})).json();assert.match(events[0].message,/отмен/iu);
 // Битый JSON получает JSON-ответ 400, а не HTML-страницу Express
 const badJson=await request('/api/login',{method:'POST',headers:{'content-type':'application/json'},body:'{broken'});
 assert.equal(badJson.status,400);
 assert.match((await badJson.json()).error,/JSON/u);
 // Неизвестный API-адрес — JSON 404, healthcheck отдаёт версию схемы из кода миграции
 const notFound=await request('/api/does-not-exist',{headers});
 assert.equal(notFound.status,404); assert.match((await notFound.json()).error,/Не найдено/u);
 const healthDb=await (await request('/api/health/db')).json();assert.equal(healthDb.schema_version,3);
 // Предел попыток входа: после 10 неудачных попыток по паре IP+логин — 429 (отдельный логин, чтобы не мешать остальным проверкам)
 for(let i=0;i<10;i++) assert.equal((await request('/api/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({login:'brute-force-target',password:'wrong-password'})})).status,401);
 assert.equal((await request('/api/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({login:'brute-force-target',password:'wrong-password'})})).status,429);

 // Проверяем живую ICS-ссылку класса и healthcheck
 assert.equal((await request('/api/health')).status,200);
 assert.equal((await request('/api/health/db')).status,200);
 const feedRes=await request('/api/feeds/c',{method:'POST',headers,body:JSON.stringify({})});
 assert.equal(feedRes.status,200);
 const feedData=await feedRes.json();
 assert.ok(feedData.token && feedData.path.startsWith('/ics/'));
 const icsRes=await request(feedData.path);
 assert.equal(icsRes.status,200);
 const icsBody=await icsRes.text();
 assert.match(icsBody,/BEGIN:VCALENDAR/);
 assert.match(icsBody,/EXDATE/);
 assert.equal((await request('/api/feeds/c',{method:'DELETE',headers})).status,200);
 assert.equal((await request(feedData.path)).status,404);
 await stop();await start();
 r=await request('/api/state',{headers}); const saved=await r.json();assert.equal(saved.version,2);assert.deepEqual(saved.state.lessons[0].cancelledDates,['2026-12-07']);
 assert.equal((await request('/api/logout',{method:'POST',headers})).status,200);
 assert.equal((await request('/api/state',{headers})).status,401);
 console.log('[PASS] API: вход, права доступа, защита от перезаписи, уведомления, сохранение после перезапуска, выход');
} finally { if(server && server.exitCode===null) await stop(); await rm(dir,{recursive:true,force:true}); }
