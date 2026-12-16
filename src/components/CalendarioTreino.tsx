import { useMemo, useState } from 'react'
import SegmentTrack from './ui/SegmentTrack'
import { shiftDate } from '../lib/day'
import { fmtDayShort } from '../lib/format'
import { monthBounds, monthName } from '../../api/_lib/rules/mes'
import { mondayOf } from '../../api/_lib/rules/manutencao'
import { trainMonth, trainWeek, weeksOnGoal, type TrainCell, type TrainKind, type TrainWorkout } from '../../api/_lib/rules/calendario-treino'
import { ChartCard, Key, Legend, contrast, useChartColors } from './charts/kit'
import { segment } from './ui/Chips'

const LETTERS = ['S', 'T', 'Q', 'Q', 'S', 'S', 'D']
const KIND_TEXT: Record<TrainKind, string> = { pernas: 'pernas', forca: 'força', outro: 'outro treino' }
const SIGN: Record<TrainKind, string> = { pernas: 'P', forca: 'F', outro: '•' }

// Treino › o calendário dos treinos, como o das calorias no Balanço: os dias
// de força (ginásio ou casa) a cheio, os de pernas noutra cor, os outros
// treinos (bicicleta, caminhada) só com contorno. Pernas a laranja: no tema
// claro, o azul do gasto e o roxo do ginásio quase não se distinguiam. Cada dia tem também uma
// letra (P, F, •), para a cor não ser a única pista. Semana ou Mês, com
// ‹ › dentro das 12 semanas que o Treino lê. O objetivo da semana é o do
// plano (goals.plano.ginasio), 3 sem plano.
export default function CalendarioTreino({
  workouts,
  today,
  from,
  goal,
}: {
  workouts: readonly TrainWorkout[]
  today: string
  /** O primeiro dia lido (as semanas e meses antes não se mostram). */
  from: string
  goal: number
}) {
  const colors = useChartColors()
  const [view, setView] = useState<'semana' | 'mes'>('semana')
  const [monday, setMonday] = useState(mondayOf(today))
  const [month, setMonth] = useState(today.slice(0, 7))
  const [picked, setPicked] = useState<string | null>(null)

  const week = useMemo(() => trainWeek(monday, workouts, today), [monday, workouts, today])
  const cal = useMemo(() => trainMonth(month, workouts, today), [month, workouts, today])
  const streak = useMemo(() => weeksOnGoal(workouts, today, goal), [workouts, today, goal])

  const prevMonth = shiftDate(`${month}-01`, -1).slice(0, 7)
  const nextMonth = shiftDate(monthBounds(month).last, 1).slice(0, 7)
  const canPrev = view === 'semana' ? shiftDate(monday, -1) >= from : `${prevMonth}-01` >= mondayOf(from)
  const canNext = view === 'semana' ? shiftDate(monday, 7) <= today : nextMonth <= today.slice(0, 7)
  const go = (dir: -1 | 1) => {
    setPicked(null)
    if (view === 'semana') setMonday(shiftDate(monday, 7 * dir))
    else setMonth(dir < 0 ? prevMonth : nextMonth)
  }

  const fill: Record<TrainKind, string> = { pernas: colors.eat, forca: colors.gym, outro: 'transparent' }
  const on = (bg: string) => (contrast(bg, colors.ink) >= contrast(bg, colors.surface) ? colors.ink : colors.surface)
  const style = (c: TrainCell) => {
    if (c.kind === 'pernas' || c.kind === 'forca') {
      const bg = fill[c.kind]
      return { background: bg, color: on(bg), border: `1px solid ${bg}` }
    }
    if (c.kind === 'outro') return { background: 'transparent', color: colors.ink, border: `1.5px dashed ${colors.health}` }
    if (c.when === 'hoje') return { background: 'transparent', color: colors.ink, border: `1px solid ${colors.ink}` }
    return { background: colors.surface2, color: colors.dim, border: `1px solid ${colors.grid}` }
  }

  const cells = view === 'semana' ? [week.cells] : cal.weeks.filter((w) => w.some((c) => c != null && c.when !== 'futuro'))
  const all = cells.flat()
  const cell = all.find((c) => c?.date === picked) ?? null
  const counts = view === 'semana' ? week : cal
  const isThisWeek = monday === mondayOf(today)

  const title =
    view === 'semana'
      ? `${counts.forca} de ${goal} dias de força`
      : `${counts.forca} ${counts.forca === 1 ? 'dia' : 'dias'} de força em ${monthName(month)}`
  const reading = [
    counts.pernas > 0 ? `${counts.pernas} de pernas` : 'nenhum de pernas',
    counts.outro > 0 ? `${counts.outro} com outro treino` : null,
    view === 'mes' && cal.bestWeek > 0 ? `melhor semana: ${cal.bestWeek}` : null,
  ]
    .filter(Boolean)
    .join(' · ')
  const periodLabel =
    view === 'semana'
      ? isThisWeek
        ? 'Esta semana'
        : `${fmtDayShort(monday)} – ${fmtDayShort(shiftDate(monday, 6))}`
      : monthName(month)

  return (
    <ChartCard
      interactive
      kicker="Os teus treinos"
      reading={title}
      aside={
        <div className="space-y-2">
          <p className="-mt-1 text-[0.9375rem] text-dim">{reading}</p>
          {streak >= 2 && (
            <p className="text-[0.9375rem] font-semibold">
              🔥 {streak} semanas seguidas com {goal} ou mais dias de força
            </p>
          )}
          <SegmentTrack className="grid grid-cols-2 font-display text-[0.9375rem] font-bold tracking-[0.08em] uppercase">
            {(
              [
                ['semana', 'Semana'],
                ['mes', 'Mês'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                onClick={() => (setView(id), setPicked(null))}
                className={`min-h-11 rounded-lg ${segment(view === id)}`}
                aria-pressed={view === id}
              >
                {label}
              </button>
            ))}
          </SegmentTrack>
          <div className="flex items-center justify-between">
            <button disabled={!canPrev} onClick={() => go(-1)} className="h-11 w-11 text-xl text-dim disabled:opacity-30" aria-label={view === 'semana' ? 'Semana anterior' : 'Mês anterior'}>
              ‹
            </button>
            <p className={`text-[0.9375rem] font-semibold ${view === 'mes' ? 'capitalize' : ''}`}>{periodLabel}</p>
            <button disabled={!canNext} onClick={() => go(1)} className="h-11 w-11 text-xl text-dim disabled:opacity-30" aria-label={view === 'semana' ? 'Semana seguinte' : 'Mês seguinte'}>
              ›
            </button>
          </div>
        </div>
      }
      legend={
        <Legend>
          <Key shape="bar" color={colors.gym} label="F força" />
          <Key shape="bar" color={colors.eat} label="P pernas" />
          <Key shape="outline" color={colors.health} label="• outro treino" />
          <Key shape="bar" color={colors.surface2} border={colors.dim} label="sem treino" />
        </Legend>
      }
    >
      <div className="grid grid-cols-7 gap-1.5 text-center" aria-label={`Treinos: ${periodLabel}`}>
        {LETTERS.map((l, i) => (
          <span key={i} className="text-[0.75rem] text-dim" aria-hidden>
            {l}
          </span>
        ))}
        {all.map((c, i) =>
          c == null ? (
            <span key={`v${i}`} />
          ) : (
            <button
              key={c.date}
              disabled={c.when === 'futuro'}
              onClick={() => setPicked(picked === c.date ? null : c.date)}
              aria-pressed={picked === c.date}
              aria-label={`${fmtDayShort(c.date)}: ${c.kind ? `${KIND_TEXT[c.kind]} (${c.names.join(', ')})` : c.when === 'hoje' ? 'hoje, ainda sem treino' : 'sem treino'}`}
              className={`relative flex aspect-square min-h-11 flex-col items-center justify-center rounded-lg text-[0.875rem] leading-none tabular-nums disabled:opacity-40 ${
                picked === c.date ? 'ring-[2.5px] ring-ink ring-offset-2 ring-offset-surface' : ''
              } ${c.when === 'hoje' && c.kind ? 'outline outline-2 outline-offset-1 outline-ink' : ''}`}
              style={style(c)}
            >
              <span className="font-semibold">{c.day}</span>
              {c.kind ? (
                <span className="mt-0.5 text-[0.8125rem] leading-none font-bold" aria-hidden>
                  {SIGN[c.kind]}
                </span>
              ) : (
                c.when === 'hoje' && (
                  <span className="mt-0.5 text-[0.625rem] leading-none font-semibold" aria-hidden>
                    hoje
                  </span>
                )
              )}
            </button>
          ),
        )}
      </div>
      {view === 'semana' && (
        <div className="mt-2 flex gap-1" aria-hidden>
          {Array.from({ length: Math.max(goal, week.forca) }, (_, i) => (
            <span key={i} className="h-1.5 flex-1 rounded-full" style={{ background: i < week.forca ? colors.gym : colors.surface2 }} />
          ))}
        </div>
      )}
      <div className="mt-2 min-h-[44px] rounded-xl bg-surface2/60 px-3 py-2" aria-live="polite">
        {cell ? (
          <p className="text-[0.9375rem]">
            <span className="text-dim">{fmtDayShort(cell.date)} · </span>
            {cell.kind ? (
              <span className="font-semibold">{cell.names.length ? cell.names.join(' + ') : KIND_TEXT[cell.kind]}</span>
            ) : (
              <span className="text-dim">{cell.when === 'hoje' ? 'ainda sem treino hoje' : 'sem treino'}</span>
            )}
          </p>
        ) : (
          <p className="pt-0.5 text-[0.875rem] text-dim">Toca num dia para veres o treino.</p>
        )}
      </div>
    </ChartCard>
  )
}
