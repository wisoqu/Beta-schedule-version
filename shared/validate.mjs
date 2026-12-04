/** Validate untrusted backups and API writes before they replace shared data. */
export function validateSchedule(s) {
 const object=x=>x && typeof x==='object' && !Array.isArray(x);
 const text=x=>typeof x==='string' && x.length<=500;
 const optText=x=>x===undefined || text(x);
 const id=x=>typeof x==='string' && x.length>0 && x.length<=150;
 const arrays=['shifts','slots','classGroups','teachers','classrooms','subjects','lessons','acknowledged'];
 if(!object(s)||(s.schemaVersion!==undefined&&(!Number.isInteger(s.schemaVersion)||s.schemaVersion<1||s.schemaVersion>100))||!object(s.meta)||!text(s.meta.schoolName)||!text(s.meta.academicYear)||!optText(s.meta.timezone)||!optText(s.meta.description)||![5,6,7].includes(s.schoolDays)||arrays.some(k=>!Array.isArray(s[k])||s[k].length>20000)) return 'Некорректная структура расписания.';
 if(s.activeDays!==undefined) {
   if(!Array.isArray(s.activeDays)||s.activeDays.length===0||s.activeDays.length>7||s.activeDays.some(d=>!Number.isInteger(d)||d<0||d>6)||new Set(s.activeDays).size!==s.activeDays.length) return 'Некорректный набор учебных дней недели.';
 }
 for(const k of arrays.filter(k=>k!=='acknowledged')) {
   if(s[k].some(x=>!object(x)||!id(x.id)) || new Set(s[k].map(x=>x.id)).size!==s[k].length) return `Некорректные или повторяющиеся записи: ${k}.`;
 }
 const shifts=new Set(s.shifts.map(x=>x.id)); const slots=new Map(s.slots.map(x=>[x.id,x])); const classes=new Map(s.classGroups.map(x=>[x.id,x]));
 const teachers=new Set(s.teachers.map(x=>x.id)); const rooms=new Set(s.classrooms.map(x=>x.id)); const subjects=new Set(s.subjects.map(x=>x.id)); const lessons=new Map(s.lessons.map(x=>[x.id,x]));
 const time=x=>typeof x==='string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(x);
 const dateValid=x=>typeof x==='string' && /^\d{4}-\d{2}-\d{2}$/.test(x) && !Number.isNaN(Date.parse(x+'T00:00:00Z')) && new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x;
 const validSlot=x=>object(x)&&id(x.id)&&shifts.has(x.shiftId)&&Number.isInteger(x.position)&&x.position>=1&&time(x.start)&&time(x.end)&&x.start<x.end&&optText(x.label)&&(x.manual===undefined||typeof x.manual==='boolean')&&(x.manualBreakAfter===undefined||(Number.isInteger(x.manualBreakAfter)&&x.manualBreakAfter>=0&&x.manualBreakAfter<=300));
 const validBellConfig=cfg=>object(cfg)&&time(cfg.startTime)&&Number.isInteger(cfg.lessonDuration)&&cfg.lessonDuration>=5&&cfg.lessonDuration<=240&&Number.isInteger(cfg.breakDuration)&&cfg.breakDuration>=0&&cfg.breakDuration<=180&&Number.isInteger(cfg.lessonsCount)&&cfg.lessonsCount>=1&&cfg.lessonsCount<=30&&Array.isArray(cfg.longBreaks)&&cfg.longBreaks.length<=30&&cfg.longBreaks.every(lb=>object(lb)&&Number.isInteger(lb.afterPosition)&&lb.afterPosition>=1&&Number.isInteger(lb.durationMinutes)&&lb.durationMinutes>=0&&lb.durationMinutes<=240);

 if(s.shifts.some(x=>!text(x.name)||!Number.isFinite(x.order)) || s.slots.some(x=>!validSlot(x))) return 'Некорректные смены или время уроков.';
 if(s.bellConfigs!==undefined) {
   if(!object(s.bellConfigs)||Object.keys(s.bellConfigs).length>20) return 'Некорректные глобальные настройки звонков.';
   for(const [shId,cfg] of Object.entries(s.bellConfigs)) if(!shifts.has(shId)||!validBellConfig(cfg)) return 'Некорректные глобальные настройки звонков.';
 }
 if(s.templates!==undefined) {
   if(!Array.isArray(s.templates)||s.templates.length>100) return 'Некорректные шаблоны звонков.';
   if(new Set(s.templates.map(t=>t?.id)).size!==s.templates.length) return 'Повторяющиеся шаблоны звонков.';
   for(const tpl of s.templates) {
     if(!object(tpl)||!id(tpl.id)||!text(tpl.name)||!optText(tpl.description)||!optText(tpl.color)||!Array.isArray(tpl.slots)||tpl.slots.length>200||tpl.slots.some(sl=>!validSlot(sl))) return 'Некорректный шаблон звонков.';
     if(tpl.shiftConfigs!==undefined) {
       if(!object(tpl.shiftConfigs)||Object.keys(tpl.shiftConfigs).length>20) return 'Некорректные настройки смен в шаблоне.';
       for(const [shId,cfg] of Object.entries(tpl.shiftConfigs)) if(!shifts.has(shId)||!validBellConfig(cfg)) return 'Некорректные настройки смен в шаблоне.';
     }
   }
 }
 if(s.dayTemplates!==undefined) {
   if(!object(s.dayTemplates)||Object.keys(s.dayTemplates).length>20) return 'Некорректная привязка шаблонов по дням.';
   for(const [d,tid] of Object.entries(s.dayTemplates)) {
     if(!/^[0-6]$/.test(d)||typeof tid!=='string'||tid.length>150) return 'Некорректная привязка шаблонов по дням.';
   }
 }
 if(s.gradeTemplates!==undefined) {
   if(!object(s.gradeTemplates)||Object.keys(s.gradeTemplates).length>50) return 'Некорректная привязка шаблонов параллелей.';
   for(const [g,tid] of Object.entries(s.gradeTemplates)) {
     if(!/^\d{1,2}$/.test(g)||typeof tid!=='string'||tid.length>150) return 'Некорректная привязка шаблонов параллелей.';
   }
 }
 if(s.classTemplates!==undefined) {
   if(!object(s.classTemplates)||Object.keys(s.classTemplates).length>2000) return 'Некорректная привязка шаблонов классов.';
   for(const [cid,tid] of Object.entries(s.classTemplates)) {
     if(!id(cid)||typeof tid!=='string'||tid.length>150) return 'Некорректная привязка шаблонов классов.';
   }
 }
 if(s.classDaySlotCounts!==undefined) {
   if(!object(s.classDaySlotCounts)||Object.keys(s.classDaySlotCounts).length>20000) return 'Некорректные настройки числа уроков классов.';
   for(const [k,cnt] of Object.entries(s.classDaySlotCounts)) {
     const parts=k.split('|');
     if(parts.length!==2||!classes.has(parts[0])||!/^[0-6]$/.test(parts[1])||!Number.isInteger(cnt)||cnt<0||cnt>30) return 'Некорректные настройки числа уроков классов.';
   }
 }
 if(s.classGroups.some(x=>!text(x.name)||!shifts.has(x.shiftId)||!Number.isFinite(x.order)||!optText(x.description))) return 'Некорректный список классов.';
 if(s.teachers.some(x=>!text(x.fullName)||!Array.isArray(x.subjects)||x.subjects.some(y=>!subjects.has(y))||!optText(x.position)||!optText(x.description)||(x.defaultClassroomId!==undefined&&x.defaultClassroomId!==''&&!rooms.has(x.defaultClassroomId)))) return 'Некорректный список педагогов.';
 if(s.classrooms.some(x=>!text(x.name)||!optText(x.floor)||!optText(x.role)||!optText(x.description)||(x.capacity!==undefined&&(!Number.isFinite(x.capacity)||x.capacity<0||x.capacity>5000)))) return 'Некорректный список кабинетов.';
 if(s.subjects.some(x=>!text(x.name)||!text(x.shortName)||(x.defaultTeacherId!==undefined&&x.defaultTeacherId!==''&&!teachers.has(x.defaultTeacherId)))) return 'Некорректный список предметов.';
 const cells=new Set();
 for(const l of s.lessons) {
  const cl=classes.get(l.classGroupId), slot=slots.get(l.slotId);
  if(!cl||!slot||cl.shiftId!==slot.shiftId||!Number.isInteger(l.day)||l.day<0||l.day>6||!text(l.note)||!text(l.subjectId)||!text(l.teacherId)||!text(l.classroomId)|| (l.subjectId&&!subjects.has(l.subjectId))||(l.teacherId&&!teachers.has(l.teacherId))||(l.classroomId&&!rooms.has(l.classroomId)) || (l.cancelledDates!==undefined&&(!Array.isArray(l.cancelledDates)||l.cancelledDates.some(d=>!dateValid(d))))) return 'Урок ссылается на отсутствующие данные или содержит ошибку.';
  if(l.overrides!==undefined) {
   if(!object(l.overrides)||Object.keys(l.overrides).length>500) return 'Некорректные разовые изменения.';
   for(const [date,o] of Object.entries(l.overrides)) if(!dateValid(date)||!object(o)||(o.subjectId!==undefined&&(!text(o.subjectId)||(o.subjectId&&!subjects.has(o.subjectId))))||(o.teacherId!==undefined&&(!text(o.teacherId)||(o.teacherId&&!teachers.has(o.teacherId))))||(o.classroomId!==undefined&&(!text(o.classroomId)||(o.classroomId&&!rooms.has(o.classroomId))))||(o.note!==undefined&&!text(o.note))) return 'Некорректные разовые изменения.';
  }
  const cell=`${l.classGroupId}|${l.day}|${l.slotId}`;if(cells.has(cell)) return 'В одной ячейке находится несколько уроков.';cells.add(cell);
  if(l.mergedWithId!==null && l.mergedWithId!==undefined) {const p=lessons.get(l.mergedWithId);if(!p||p.id===l.id||p.mergedWithId!==l.id||p.classGroupId===l.classGroupId||p.day!==l.day||p.slotId!==l.slotId||p.subjectId!==l.subjectId||p.teacherId!==l.teacherId||p.classroomId!==l.classroomId||JSON.stringify(p.cancelledDates||[])!==JSON.stringify(l.cancelledDates||[])||JSON.stringify(p.overrides||{})!==JSON.stringify(l.overrides||{})) return 'Некорректная связь совмещённых уроков.';}
 }
 if(s.acknowledged.some(x=>!text(x))) return 'Некорректные отметки накладок.';
 return null;
}
