/** Validate untrusted backups and API writes before they replace shared data. */
export function validateSchedule(s) {
 const object=x=>x && typeof x==='object' && !Array.isArray(x);
 const text=x=>typeof x==='string' && x.length<=500;
 const optText=x=>x===undefined || text(x);
 const id=x=>typeof x==='string' && x.length>0 && x.length<=150;
 const arrays=['shifts','slots','classGroups','teachers','classrooms','subjects','lessons','acknowledged'];
 if(!object(s)||(s.schemaVersion!==undefined&&(!Number.isInteger(s.schemaVersion)||s.schemaVersion<1||s.schemaVersion>100))||!object(s.meta)||!text(s.meta.schoolName)||!text(s.meta.academicYear)||!optText(s.meta.timezone)||!optText(s.meta.description)||![5,6,7].includes(s.schoolDays)||arrays.some(k=>!Array.isArray(s[k])||s[k].length>20000)) return 'Некорректная структура расписания.';
 for(const k of arrays.filter(k=>k!=='acknowledged')) {
   if(s[k].some(x=>!object(x)||!id(x.id)) || new Set(s[k].map(x=>x.id)).size!==s[k].length) return `Некорректные или повторяющиеся записи: ${k}.`;
 }
 const shifts=new Set(s.shifts.map(x=>x.id)); const slots=new Map(s.slots.map(x=>[x.id,x])); const classes=new Map(s.classGroups.map(x=>[x.id,x]));
 const teachers=new Set(s.teachers.map(x=>x.id)); const rooms=new Set(s.classrooms.map(x=>x.id)); const subjects=new Set(s.subjects.map(x=>x.id)); const lessons=new Map(s.lessons.map(x=>[x.id,x]));
 const time=x=>typeof x==='string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(x);
 const dateValid=x=>typeof x==='string' && /^\d{4}-\d{2}-\d{2}$/.test(x) && !Number.isNaN(Date.parse(x+'T00:00:00Z')) && new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x;
 const validSlot=x=>object(x)&&id(x.id)&&shifts.has(x.shiftId)&&Number.isInteger(x.position)&&x.position>=1&&time(x.start)&&time(x.end)&&x.start<x.end&&optText(x.label);
 if(s.shifts.some(x=>!text(x.name)||!Number.isFinite(x.order)) || s.slots.some(x=>!validSlot(x))) return 'Некорректные смены или время уроков.';
 if(s.templates!==undefined) {
   if(!Array.isArray(s.templates)||s.templates.length>100) return 'Некорректные шаблоны звонков.';
   if(new Set(s.templates.map(t=>t?.id)).size!==s.templates.length) return 'Повторяющиеся шаблоны звонков.';
   for(const tpl of s.templates) {
     if(!object(tpl)||!id(tpl.id)||!text(tpl.name)||!optText(tpl.description)||!Array.isArray(tpl.slots)||tpl.slots.length>200||tpl.slots.some(sl=>!validSlot(sl))) return 'Некорректный шаблон звонков.';
   }
 }
 if(s.dayTemplates!==undefined) {
   if(!object(s.dayTemplates)||Object.keys(s.dayTemplates).length>20) return 'Некорректная привязка шаблонов по дням.';
   for(const [d,tid] of Object.entries(s.dayTemplates)) {
     if(!/^[0-5]$/.test(d)||typeof tid!=='string'||tid.length>150) return 'Некорректная привязка шаблонов по дням.';
   }
 }
 if(s.classGroups.some(x=>!text(x.name)||!shifts.has(x.shiftId)||!Number.isFinite(x.order)||!optText(x.description))) return 'Некорректный список классов.';
 if(s.teachers.some(x=>!text(x.fullName)||!Array.isArray(x.subjects)||x.subjects.some(y=>!subjects.has(y))||!optText(x.position)||!optText(x.description)||(x.defaultClassroomId!==undefined&&x.defaultClassroomId!==''&&!rooms.has(x.defaultClassroomId)))) return 'Некорректный список педагогов.';
 if(s.classrooms.some(x=>!text(x.name)||!optText(x.floor)||!optText(x.role)||!optText(x.description)||(x.capacity!==undefined&&(!Number.isFinite(x.capacity)||x.capacity<0||x.capacity>5000)))) return 'Некорректный список кабинетов.';
 if(s.subjects.some(x=>!text(x.name)||!text(x.shortName)||(x.defaultTeacherId!==undefined&&x.defaultTeacherId!==''&&!teachers.has(x.defaultTeacherId)))) return 'Некорректный список предметов.';
 const cells=new Set();
 for(const l of s.lessons) {
  const cl=classes.get(l.classGroupId), slot=slots.get(l.slotId);
  if(!cl||!slot||cl.shiftId!==slot.shiftId||!Number.isInteger(l.day)||l.day<0||l.day>5||!text(l.note)||!text(l.subjectId)||!text(l.teacherId)||!text(l.classroomId)|| (l.subjectId&&!subjects.has(l.subjectId))||(l.teacherId&&!teachers.has(l.teacherId))||(l.classroomId&&!rooms.has(l.classroomId)) || (l.cancelledDates!==undefined&&(!Array.isArray(l.cancelledDates)||l.cancelledDates.some(d=>!dateValid(d))))) return 'Урок ссылается на отсутствующие данные или содержит ошибку.';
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
