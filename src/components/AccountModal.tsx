import { useCallback, useEffect, useState } from "react";
import { Modal } from "./Modal.tsx";

type Account = { id: number; login: string; role: string };
type ApiFetch = (url: string, options?: RequestInit) => Promise<Response>;
const inputClass = "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-base text-zinc-900 focus:outline-sky-600";

export function AccountModal({ login, admin, apiFetch, onClose }: { login: string; admin: boolean; apiFetch: ApiFetch; onClose: () => void }) {
  const [users,setUsers] = useState<Account[]>([]);
  const [newLogin,setNewLogin] = useState(""); const [newPassword,setNewPassword] = useState("");
  const [current,setCurrent] = useState(""); const [password,setPassword] = useState("");
  const [message,setMessage] = useState(""); const [error,setError] = useState("");
  const refresh = useCallback(async()=>{if(!admin) return; const r=await apiFetch('/api/users'); if(r.ok) setUsers(await r.json()); else setError('Не удалось загрузить пользователей.');},[admin,apiFetch]);
  useEffect(()=>{void refresh();},[refresh]);
  const send = async (url:string, body:object) => { const r=await apiFetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}); const data=await r.json().catch(()=>({})); if(!r.ok) throw new Error(data.error || 'Не удалось выполнить действие.'); };
  return <Modal title="Учётная запись" subtitle={`Вы вошли как ${login}`} onClose={onClose} width="max-w-xl">
    <div className="space-y-5">
      <form className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-700" onSubmit={async e=>{e.preventDefault();setError('');setMessage('');try{await send('/api/password',{current,password});setCurrent('');setPassword('');setMessage('Пароль изменён. Остальные сеансы этой учётной записи завершены.');}catch(e){setError(e instanceof Error?e.message:'Ошибка');}}}>
        <h3 className="mb-3 font-bold">Изменить свой пароль</h3>
        <div className="grid gap-3 sm:grid-cols-2"><label className="text-sm">Текущий пароль<input className={inputClass} type="password" autoComplete="current-password" value={current} onChange={e=>setCurrent(e.target.value)} required /></label><label className="text-sm">Новый пароль<input className={inputClass} type="password" minLength={10} autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)} required /></label></div>
        <button type="submit" className="mt-3 rounded-lg border border-zinc-300 px-4 py-2 text-sm font-semibold">Изменить пароль</button>
      </form>
      {admin && <section className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-700"><h3 className="font-bold">Сотрудники</h3><p className="mt-1 text-sm text-zinc-600 dark:text-zinc-300">У каждого сотрудника свой логин и пароль. Все сотрудники могут изменять расписание.</p>
        <ul className="my-3 divide-y divide-zinc-100 dark:divide-zinc-700">{users.map(u=><li key={u.id} className="flex items-center justify-between gap-2 py-2 text-sm"><span>{u.login} {u.role==='admin'?'· администратор':''}</span>{u.login!==login && <button type="button" className="rounded border border-red-200 px-3 py-1 text-red-700" onClick={async()=>{if(!window.confirm(`Удалить пользователя «${u.login}» и завершить его сеансы?`))return; const r=await apiFetch(`/api/users/${u.id}`,{method:'DELETE'}); if(r.ok){setMessage('Пользователь удалён.');await refresh();} else setError('Не удалось удалить пользователя.');}}>Удалить</button>}</li>)}</ul>
        <form onSubmit={async e=>{e.preventDefault();setError('');setMessage('');try{await send('/api/users',{login:newLogin,password:newPassword});setNewLogin('');setNewPassword('');setMessage('Пользователь добавлен.');await refresh();}catch(e){setError(e instanceof Error?e.message:'Ошибка');}}} className="grid gap-3 sm:grid-cols-2"><label className="text-sm">Логин сотрудника<input className={inputClass} value={newLogin} onChange={e=>setNewLogin(e.target.value)} required maxLength={150} /></label><label className="text-sm">Пароль сотрудника<input className={inputClass} type="password" minLength={10} autoComplete="new-password" value={newPassword} onChange={e=>setNewPassword(e.target.value)} required /></label><button className="rounded-lg bg-sky-700 px-4 py-2 text-sm font-bold text-white sm:col-span-2" type="submit">Добавить сотрудника</button></form>
      </section>}
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}{message && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{message}</p>}
    </div>
  </Modal>;
}
