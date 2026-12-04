// Optional real-browser acceptance test. See README for Chromium setup.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import os from 'node:os'; import path from 'node:path'; import { createServer } from 'node:http';
import { chromium as playwright } from 'playwright-core';
import chromium from '@sparticuz/chromium';
const dir=await mkdtemp(path.join(os.tmpdir(),'schedule-browser-'));
const port=41000+Math.floor(Math.random()*1000);
const server=spawn(process.execPath,['server/index.mjs'],{env:{...process.env,DATA_DIR:dir,PORT:String(port),ADMIN_LOGIN:'test',ADMIN_PASSWORD:'test-password-123'},stdio:['ignore','pipe','pipe']});
let browser;
const ok=msg=>console.log('[PASS]',msg);
try {
 let log='';while(!log.includes('запущен')) {const [chunk]=await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('Server exited')})]);log+=String(chunk);}
 browser=await playwright.launch({headless:true,executablePath:await chromium.executablePath(),args:chromium.args.filter(arg => arg !== '--disable-web-security' && arg !== '--allow-running-insecure-content')});
 const context=await browser.newContext({viewport:{width:1440,height:900}}); const page=await context.newPage();
 page.setDefaultTimeout(15000);
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 page.on('dialog',async d=>d.accept());
 const url=`http://127.0.0.1:${port}`;
 await page.goto(url); await page.getByLabel('Логин').fill('test');await page.getByLabel('Пароль').fill('test-password-123');await page.getByRole('button',{name:'Войти',exact:true}).click();
 await page.getByText('Начнём с классов').waitFor();ok('Вход и пустое рабочее пространство');
 await page.getByRole('button',{name:'Учётная запись'}).click();let account=page.getByRole('dialog');
 await account.getByRole('button',{name:/Сотрудники/}).click();
 await account.getByLabel('Логин сотрудника').fill('teacher');await account.getByLabel('Пароль сотрудника').fill('teacher-password-123');await account.getByRole('button',{name:'Добавить сотрудника'}).click();await account.getByText('Пользователь добавлен.').waitFor();await account.getByRole('button',{name:'Закрыть'}).click();ok('Администратор создаёт личную учётную запись');

 await page.getByRole('button',{name:'Открыть справочники'}).click();
 const dialog=page.getByRole('dialog');
 await dialog.getByPlaceholder(/Название класса/).fill('5А');await dialog.getByPlaceholder(/Название класса/).press('Enter');
 await dialog.getByPlaceholder(/Название класса/).fill('5Б');await dialog.getByPlaceholder(/Название класса/).press('Enter');
 await dialog.getByRole('button',{name:/Педагоги/}).click();
 const teacherInput=dialog.getByPlaceholder(/ФИО педагогов через запятую/);await teacherInput.fill('Иванова Анна Петровна, Петров Сергей Иванович');await teacherInput.press('Enter');
 await dialog.getByRole('button',{name:'Переименовать: Иванова Анна Петровна'}).click();
 await dialog.getByLabel('Должность').fill('Учитель математики');
 await dialog.getByRole('button',{name:'Сохранить',exact:true}).click();
 await dialog.getByRole('button',{name:/Кабинеты/}).click();
 await dialog.getByLabel('Поиск в списке').fill('209А');
 await dialog.getByRole('button',{name:/Переименовать:.*209А/}).click();
 await dialog.getByLabel('Назначение кабинета').fill('Математика');
 await dialog.getByRole('button',{name:'Сохранить',exact:true}).click();
 await dialog.getByRole('button',{name:'Закрыть'}).click();
 await page.getByRole('button',{name:'Добавить урок: 5А, 1 урок'}).waitFor();ok('Классы, педагоги, должность и назначение кабинета');
 // Settings cancellation must not mutate the database.
 await page.getByRole('button',{name:'Настройки доски'}).click();
 const settings=page.getByRole('dialog');const originalTime=await settings.getByLabel('Начало урока 1').first().inputValue();
 await settings.getByLabel('Начало урока 1').first().fill('07:30');await settings.getByRole('button',{name:'Отмена',exact:true}).click();
 await page.getByRole('button',{name:'Настройки доски'}).click();assert.equal(await page.getByRole('dialog').getByLabel('Начало урока 1').first().inputValue(),originalTime);await page.getByRole('dialog').getByRole('button',{name:'Отмена',exact:true}).click();ok('Отмена настроек не меняет время уроков');
 await page.getByRole('button',{name:'Добавить урок: 5А, 1 урок'}).click();
 let editor=page.getByRole('dialog');
 await editor.locator('label').filter({hasText:'Предмет'}).first().locator('select').selectOption({label:'Математика'});
 await editor.locator('label').filter({hasText:'Педагог'}).first().locator('select').selectOption({label:'Иванова Анна Петровна'});
 await editor.locator('label').filter({hasText:'Кабинет'}).first().locator('select').selectOption({label:'209А · 2 этаж · Математика'});
 await editor.getByRole('button',{name:'Сохранить',exact:true}).click();await editor.waitFor({state:'hidden'});
 await page.getByText('Сохранено',{exact:true}).waitFor();
 const cellFound=page.locator('[data-board-cell][data-class-id]').filter({hasText:'Иванова Анна'}).first();await cellFound.waitFor();
 const classA=await cellFound.getAttribute('data-class-id');const slotA=await cellFound.getAttribute('data-slot-id');const cellA=page.locator(`[data-board-cell][data-class-id="${classA}"][data-slot-id="${slotA}"]`);
 await page.getByRole('button',{name:'Добавить урок: 5Б, 1 урок'}).click();editor=page.getByRole('dialog');
 await editor.locator('label').filter({hasText:'Предмет'}).first().locator('select').selectOption({label:'Математика'});
 await editor.locator('label').filter({hasText:'Педагог'}).first().locator('select').selectOption({label:'Иванова Анна Петровна'});
 await editor.getByRole('button',{name:'Сохранить',exact:true}).click();await editor.waitFor({state:'hidden'});
 // Drag with real pointer events to an empty cell and back.
 const slotTwo=page.getByRole('button',{name:'Добавить урок: 5А, 2 урок'});
 const slotTwoId=await slotTwo.locator('..').getAttribute('data-slot-id');
 const source=await cellA.locator('.lesson-card').boundingBox();const target=await slotTwo.boundingBox();assert.ok(source && target);
 await page.mouse.move(source.x+source.width/2,source.y+source.height/2);await page.mouse.down();await page.mouse.move(target.x+target.width/2,target.y+target.height/2,{steps:8});await page.mouse.up();
 const moved=page.locator(`[data-board-cell][data-class-id="${classA}"][data-slot-id="${slotTwoId}"]`);
 await page.getByRole('button',{name:'Добавить урок: 5А, 1 урок'}).waitFor();
 const m=await moved.locator('.lesson-card').boundingBox();const back=await page.getByRole('button',{name:'Добавить урок: 5А, 1 урок'}).boundingBox();assert.ok(m && back);
 await page.mouse.move(m.x+m.width/2,m.y+m.height/2);await page.mouse.down();await page.mouse.move(back.x+back.width/2,back.y+back.height/2,{steps:8});await page.mouse.up();
 await cellA.locator('.lesson-card').waitFor();ok('Реальное перетаскивание урока и возврат');
 await page.getByTitle('Накладки').click();await page.getByText('Педагог в двух уроках одновременно').first().waitFor();
 await page.getByRole('button',{name:'Это не ошибка'}).first().click();await page.getByText('Отмечено как «не ошибка»').waitFor();ok('Создание уроков и подтверждение накладки');
 await page.getByRole('button',{name:'Закрыть',exact:true}).first().click();
 // Merge with an occupied cell, then split without losing either lesson.
 await cellA.locator('.lesson-card').click(); editor=page.getByRole('dialog');
 await editor.locator('select').filter({has:page.locator('option', {hasText:'Не объединять'})}).selectOption({label:'5Б'});
 await editor.getByRole('button',{name:'Закрыть'}).click();
 assert.equal(await page.locator('.lesson-card').count(),2);
 await cellA.locator('.lesson-card').click();editor=page.getByRole('dialog');await editor.getByRole('button',{name:'Развести совмещёнку'}).click();await editor.getByRole('button',{name:'Закрыть'}).click();
 assert.equal(await page.locator('.lesson-card').count(),2);ok('Объединение и разделение не удаляет уроки');
 // One-day replacement and cancellation of current week's Monday.
 await cellA.locator('.lesson-card').click();editor=page.getByRole('dialog');
 await editor.getByText('Заменить педагога, предмет или кабинет на эту дату').click();
 await editor.locator('label').filter({hasText:'Педагог'}).first().locator('select').selectOption({label:'Петров Сергей Иванович'});
 await editor.getByRole('button',{name:'Сохранить разовую замену'}).click();await editor.waitFor({state:'hidden'});
 await cellA.getByText('Разовое изменение').waitFor();await cellA.getByText('Петров Сергей').waitFor();
 await cellA.locator('.lesson-card').click();editor=page.getByRole('dialog');await editor.getByRole('button',{name:'Отменить урок на эту дату'}).click();await editor.waitFor({state:'hidden'});await cellA.getByText('Отменено').waitFor();
 await cellA.locator('.lesson-card').click();editor=page.getByRole('dialog');await editor.getByRole('button',{name:'Восстановить урок'}).click();await editor.waitFor({state:'hidden'});await cellA.getByText('Разовое изменение').waitFor();
 await page.getByRole('button',{name:'Следующая неделя'}).click();await cellA.getByText('Иванова Анна').waitFor();assert.equal(await cellA.getByText('Разовое изменение').count(),0);
 await page.getByRole('button',{name:'Сегодня'}).click();await cellA.getByText('Разовое изменение').waitFor();ok('Разовые изменения отображаются только в нужную неделю');
 await page.getByRole('button',{name:/Изменения/}).click();await page.getByText(/Разовая замена:/).first().waitFor();ok('Разовая замена, отмена и журнал изменений');
 await page.getByRole('button',{name:'Экспорт',exact:true}).click();const exportDialog=page.getByRole('dialog');
 const downloadPromise=page.waitForEvent('download');await exportDialog.getByRole('button',{name:'ICS',exact:true}).click();const download=await downloadPromise;const exportPath=path.join(dir,'schedule.ics');await download.saveAs(exportPath);const ics=await readFile(exportPath,'utf8');assert.match(ics,/EXDATE:/);assert.match(ics,/Петров Сергей/);await exportDialog.getByRole('button',{name:'Закрыть'}).click();
 await page.emulateMedia({media:'print'});assert.equal(await page.locator('.print-page').count(),5);assert.ok(await page.locator('.print-page').first().isVisible());await page.emulateMedia({media:'screen'});ok('Экспорт календаря и печатная неделя');
 await page.getByText('Сохранено',{exact:true}).waitFor();await page.reload();await page.locator('[data-board-cell] .lesson-card').first().waitFor();await page.getByText('Разовое изменение').first().waitFor();ok('Данные после перезагрузки');
 // A second user receives saved changes without a page refresh.
 const secondContext=await browser.newContext({viewport:{width:1280,height:800}});const second=await secondContext.newPage();await second.goto(url);
 await second.getByLabel('Логин').fill('teacher');await second.getByLabel('Пароль').fill('teacher-password-123');await second.getByRole('button',{name:'Войти',exact:true}).click();await second.locator('[data-board-cell]').first().waitFor();
 await second.locator('.lesson-card').first().click();const editing=second.getByRole('dialog');await editing.getByPlaceholder('Например: для 9Б').fill('Черновик без потери');
 await page.getByRole('button',{name:'Справочники'}).click();const dict2=page.getByRole('dialog');await dict2.getByPlaceholder(/Название класса/).fill('6А');await dict2.getByPlaceholder(/Название класса/).press('Enter');await dict2.getByRole('button',{name:'Закрыть'}).click();await page.getByText('Сохранено',{exact:true}).waitFor();
 await second.getByText('Другой сотрудник изменил расписание.',{exact:false}).waitFor({timeout:20000});assert.equal(await editing.getByPlaceholder('Например: для 9Б').inputValue(),'Черновик без потери');await editing.getByRole('button',{name:'Закрыть'}).click();
 await second.getByRole('button',{name:'Добавить урок: 6А, 1 урок'}).waitFor({timeout:20000});await secondContext.close();ok('Изменения появляются у второго пользователя');
 // Check board columns are not visually overlapping.
 const cards=await page.locator('[data-board-cell] .lesson-card').evaluateAll(els=>els.slice(0,2).map(el=>{let r=el.getBoundingClientRect();return {left:r.left,right:r.right};}));
 assert.ok(cards.length===2 && cards[0].right <= cards[1].left+1,JSON.stringify(cards));
 // A narrow screen keeps login, board and dialogs usable.
 await page.setViewportSize({width:390,height:844});await page.getByRole('button',{name:'Действия',exact:true}).click();await page.getByRole('button',{name:'Справочники'}).click();assert.ok(await page.getByRole('dialog').isVisible());await page.getByRole('dialog').getByRole('button',{name:'Закрыть'}).click();
 ok('Адаптивность и отсутствие перекрытия карточек');
 // Exercise embedded preview with cookies stripped on every API request.
 const parent=createServer((_req,res)=>{res.setHeader('Content-Type','text/html');res.end(`<iframe src="http://127.0.0.1:${port}/" style="width:1200px;height:850px"></iframe>`);});
 await new Promise(resolve=>parent.listen(0,'127.0.0.1',resolve));
 const parentPort=parent.address().port;const embedded=await browser.newContext();await embedded.route('**/api/**',async route=>{const headers=await route.request().allHeaders();delete headers.cookie;await route.continue({headers});});
 const outer=await embedded.newPage();await outer.goto(`http://localhost:${parentPort}/`);const frame=outer.frameLocator('iframe');await frame.getByLabel('Логин').fill('teacher');await frame.getByLabel('Пароль').fill('teacher-password-123');await frame.getByRole('button',{name:'Войти',exact:true}).click();await frame.locator('[data-board-cell]').first().waitFor();ok('Встроенный просмотр входит и открывает доску без cookies');
 await embedded.close();await new Promise(resolve=>parent.close(resolve));
 assert.deepEqual(errors,[]);await context.close();
} finally {if(browser)await browser.close();server.kill();await once(server,'exit');await rm(dir,{recursive:true,force:true});}
