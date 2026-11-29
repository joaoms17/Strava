import { useSheet } from '../lib/sheet'
import { nextSplit, type SplitWorkout } from '../../api/_lib/rules/splits'
import type { Favorite } from '../lib/types'
import Icon from './ui/Icon'

const ago = (days: number | null) =>
  days == null ? 'ainda não fizeste' : days === 0 ? 'fizeste hoje' : days === 1 ? 'há 1 dia' : `há ${days} dias`

// No Treino: o split a fazer hoje — o feito há mais tempo (regra pura, sem
// IA). Tocar abre «Treino de <split>». Só com 2 ou mais splits.
export default function SplitHoje({ splits, workouts, today }: { splits: Favorite[]; workouts: SplitWorkout[]; today: string }) {
  const sheet = useSheet()
  const next = nextSplit(splits, workouts, today)
  if (!next) return null
  return (
    <button
      onClick={() => sheet.open('treino-split', { fav: next.split.id })}
      className="flex w-full items-center gap-3 rounded-[18px] border border-line bg-surface p-4 text-left"
    >
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface2 text-burn">
        <Icon name="dumbbell" size={22} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-display text-[1.375rem] leading-none font-extrabold uppercase">Hoje: {next.split.name}</span>
        <span className="mt-1 block text-[0.9375rem] text-dim">{ago(next.days)}</span>
      </span>
      <Icon name="chevron" size={20} />
    </button>
  )
}
