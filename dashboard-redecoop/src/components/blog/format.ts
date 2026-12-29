const MINUTE = 60_000

export function timeAgo(iso: string | null, now = Date.now()): string {
  if (!iso) return ''
  const minutes = Math.round((now - new Date(iso).getTime()) / MINUTE)
  if (minutes < 1) return 'agora'
  if (minutes < 60) return `há ${minutes} min`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `há ${hours} h`
  const days = Math.round(hours / 24)
  if (days < 30) return days === 1 ? 'há 1 dia' : `há ${days} dias`
  return `em ${new Date(iso).toLocaleDateString('pt-BR')}`
}

export function dateTime(iso: string): string {
  const date = new Date(iso)
  const time = date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  return `${date.toLocaleDateString('pt-BR')} às ${time}`
}

/** ISO → valor de `<input type="datetime-local">`, no horário deste computador. */
export function toLocalInput(iso: string): string {
  const date = new Date(iso)
  if (!iso || Number.isNaN(date.getTime())) return ''
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function fromLocalInput(value: string): string {
  const date = new Date(value)
  return value && !Number.isNaN(date.getTime()) ? date.toISOString() : ''
}

export function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`
}
