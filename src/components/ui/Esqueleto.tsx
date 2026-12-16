// Esqueleto do que vem aí (docs/ux-regras.md, limiar de Doherty): em vez de só
// «A analisar…» a piscar, a forma do resultado aparece logo (as linhas dos
// alimentos e o total), e o texto diz o que se está a fazer. Com «reduzir
// movimento» fica parado.
export default function Esqueleto({ label, rows = 3 }: { label: string; rows?: number }) {
  return (
    <div className="space-y-3" role="status" aria-live="polite">
      <p className="text-[1.0625rem]">{label}</p>
      <div className="space-y-2.5" aria-hidden>
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex items-center gap-3">
            <span className="skeleton h-4 flex-1 rounded-md" style={{ maxWidth: `${[78, 62, 70, 55][i % 4]}%` }} />
            <span className="skeleton h-4 w-14 rounded-md" />
          </div>
        ))}
        <span className="skeleton block h-5 w-1/3 rounded-md" />
      </div>
    </div>
  )
}
