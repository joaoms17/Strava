# Treinos por split, sugestões e limpeza do registo de séries — desenho (2026-11-29)

## Porquê
O João deixou o plano «Fase 1 · Dia 1/2/3» e o registo de séries e pesos: não os
usa no ginásio. Treina por splits — Costas + Bíceps, Peito + Tríceps, Pernas,
Ombro — e quer: escolher o split ao registar (e mudá-lo depois); ao escolher um
split e o sítio (casa/ginásio), um treino sugerido para LER (sem preencher
nada); e uma sugestão de «o que treinar hoje». Só ele treina no ginásio (a
Joana não tem dados de ginásio).

## Objetivos
1. **Splits = favoritos de treino** (`favorites.kind='workout'`, `workout.type='strength'`).
   Os 4 splits do João são criados na base de dados (seed à parte). Aparecem
   como os favoritos aparecem hoje no registo de treino (WorkoutLogOptions).
2. **Tocar num split de força** abre uma folha nova «Treino de <split>»:
   escolher **Casa** ou **Ginásio** → `POST /api/workout/suggest
   { favorite_id, place }` → a IA devolve 4–6 exercícios
   `{ nome, series, reps, nota }` + uma linha de aquecimento; mostra-se só para
   ler. Botão **«Feito»** grava o treino (o `save` existente com `favorite_id`,
   tipo strength, minutos por omissão do favorito). «Outra sugestão» pede outra.
   - Contexto da IA: o split, o sítio, o material de casa
     (`profile.goals.material_casa`, texto), os cuidados com o joelho
     (`profile.goals.treino_cuidados`, texto), os últimos 14 dias de treinos
     (data e nome) — para variar.
   - Modelo: MODELS.text (Haiku 5.5), structuredCall, kind `workout_suggest`
     (conta para o limite da IA como texto); prompt versionado
     `prompts/workout-suggest.v1.md`.
3. **«Hoje: <split>»**: cartão no ecrã Treino com o split de força feito há
   mais tempo (pelo `workouts.favorite_id` / nome), «há N dias» (ou «ainda não
   fizeste»); tocar abre a folha do ponto 2. Regra pura
   (`rules/splits.ts: nextSplit`), sem IA. Só com 2 ou mais favoritos de força.
4. **«Qual foi?»** (treinos do relógio sem tipo) passa a oferecer os favoritos
   de força (os splits) em vez dos dias do plano; mudar o tipo depois continua
   em «Qual dos teus treinos foi?» na ficha do treino.
5. **Limpeza (UI e código)**: sai o ecrã Ginásio (`/treino/ginasio`), o
   registo de séries (ExercisePicker, LoadChart «Cargas no ginásio»,
   «Registar as séries», «Ver e corrigir as séries», séries no «Dizer treino»,
   exercícios no TemplateSheet, editor do catálogo em Avançado, exportação CSV
   do exercise_log), o plano «Fase 1» (PlanoTreinoCard, /treino/plano,
   PlanoSheet, PlanoViews, rules/plano-treino.ts exceto o que o «Qual foi?»
   ainda precisa) e a cache/fila offline do ginásio. O código morto sai
   (knip). A API `strength`/`join`-de-séries pode ficar se ainda for chamada;
   o que deixar de ter chamador sai.

## Não-objetivos
- A previsão do peso de manhã (pedido seguinte).
- Mexer nos treinos de bicicleta/caminhada.
- Apagar tabelas (exercise_log, exercise_catalog ficam no schema; os dados do
  João apagam-se à parte).

## Dados (feito à parte, no Supabase, depois do merge)
- Apagar as linhas de `exercise_log` do João; tirar `goals.plano_treino`
  (guardando `cuidados` em `goals.treino_cuidados`); apagar os 6 favoritos de
  treino antigos (os treinos que os referem ficam com o nome, `favorite_id`
  a null).
- Criar os 4 favoritos de split; `goals.material_casa` = «halteres, discos,
  barra pequena (não olímpica), banco, elásticos».

## Decisões minhas
- Splits como favoritos: reaproveita nome, edição de tipo e «Qual foi?».
- «O que treinar» por regra (o mais antigo), não IA: previsível e grátis.
- Sugestão com Haiku 5.5 (barato; é texto).
