import { fmt1, fmtInt, fmtKcal } from '../lib/format'
import type { PredictionReason, WeightPrediction } from '../../api/_lib/rules/previsao-peso'

// «−0,08», «+0,27», «+0,3»: o efeito em kg, com o sinal e até 2 casas.
function fmtEffect(kg: number): string {
  const abs = (Math.round(Math.abs(kg) * 100) / 100).toFixed(2).replace(/0$/, '').replace('.', ',')
  return `${kg < 0 ? '−' : '+'}${abs}`
}

function reasonText(r: PredictionReason): string {
  switch (r.id) {
    case 'kcal':
      return r.amount < 0
        ? `Défice de ${fmtKcal(-r.amount)} kcal ontem`
        : `Mais ${fmtKcal(r.amount)} kcal do que gastas, ontem`
    case 'hidratos':
      return `${r.amount > 0 ? 'Mais' : 'Menos'} ${fmtInt(Math.abs(r.amount))} g de hidratos do que o costume`
    case 'pernas':
      return 'Treino de pernas ontem'
    case 'restaurante':
      return 'Comida de restaurante ontem'
    case 'media':
      return `Ontem estavas ${r.amount > 0 ? 'acima' : 'abaixo'} da tua média da semana`
    case 'tendencia':
      return `A tua tendência das últimas 2 semanas (${r.amount < 0 ? '−' : '+'}${fmt1(Math.abs(r.amount))} kg por semana)`
  }
}

// Hoje, junto da pesagem: de manhã, a previsão do peso com o intervalo e as
// razões; depois de te pesares, uma linha com o previsto e a diferença.
export default function PrevisaoPeso({ prediction, actualKg }: { prediction: WeightPrediction; actualKg: number | null }) {
  // A diferença faz-se com os números mostrados (77,4 − 77,6 = −0,2).
  const shown = Math.round(prediction.kg * 10) / 10
  if (actualKg != null) {
    const diff = Math.round((Math.round(actualKg * 10) / 10 - shown) * 10) / 10
    return (
      <p className="rounded-2xl border border-line px-4 py-3 text-[0.9375rem] text-dim tabular-nums">
        Previsto {fmt1(shown)} · pesaste {fmt1(actualKg)}{' '}
        ({`${diff < 0 ? '−' : diff > 0 ? '+' : ''}${fmt1(Math.abs(diff))}`})
      </p>
    )
  }
  return (
    <div className="space-y-1.5 rounded-2xl border border-line p-4">
      <p className="text-[1.0625rem]">
        Previsão para hoje: <span className="num font-semibold">{fmt1(prediction.kg)}&nbsp;kg</span>{' '}
        <span className="text-dim tabular-nums">
          ({fmt1(prediction.low)}–{fmt1(prediction.high)})
        </span>
      </p>
      {prediction.reasons.length > 0 && (
        <ul className="space-y-0.5 text-[0.875rem] text-dim">
          {prediction.reasons.map((r) => (
            <li key={r.id}>
              {reasonText(r)} ({fmtEffect(r.kg)})
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
