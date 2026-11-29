import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { useDataVersion } from './events'
import { strengthFavorites } from '../../api/_lib/rules/splits'
import type { Favorite } from './types'

// Os teus splits do ginásio (os teus treinos de força), pela ordem em que os
// criaste. Quem não os tem (a Joana) recebe uma lista vazia e não vê nada
// do «Qual foi?» nem do «Hoje: <split>».
export function useSplits(): Favorite[] {
  const version = useDataVersion()
  const [splits, setSplits] = useState<Favorite[]>([])
  useEffect(() => {
    void supabase
      .from('favorites')
      .select('*')
      .eq('kind', 'workout')
      .eq('archived', false)
      .order('created_at', { ascending: true })
      .then(({ data }) => setSplits(strengthFavorites((data ?? []) as Favorite[])))
  }, [version])
  return splits
}
