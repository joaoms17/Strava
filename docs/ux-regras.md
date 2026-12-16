# Regras de UX/UI da Daily Track

As regras do João para todo o trabalho de interface (16 dez 2026). Valem para
ecrãs novos e para mexer nos antigos; antes de fechar um PR de interface,
confirmar a lista «Evitar».

## Evitar (sinais de «AI slop»)
- Setas em todos os botões (a seta só quando se navega para outro ecrã)
- Pontinhos separadores entre palavras (« · ») em vez de frases
- Abuso de eyebrows (mini-títulos por cima do título) e de pills por cima do título
- Fundos creme e brilhos desfocados atrás do topo
- Uma palavra em itálico no título; a fonte Instrument Serif
- Ícones de brilho (sparkle)
- Tudo dentro de cartões; 3 cartões com ícone em fila
- Bordas coloridas à esquerda
- Secções numeradas (só quando a ordem é mesmo um passo a passo)
- Pontos verdes a pulsar (pulsar só como «a carregar»)
- Secções a aparecer com fade ao fazer scroll
- Dithering
- Texto: as palavras «quiet» e «real», frases de duas palavras, números inventados

## Fazer: micro-interações
- Botão ao premir: encolhe ligeiramente (scale 0,96)
- Confirmação de uma ação: um pequeno pulse
- Separadores: o indicador desliza para o novo (posição e largura animadas em conjunto)
- Números: contam até ao novo valor, com `font-variant-numeric: tabular-nums`
- Cartões e detalhes: abrem a partir do próprio elemento tocado, sem perder o sítio
- Ícones: transformam-se no seguinte (ex.: menu → X, rotação de 45°, ~300 ms) ou crossfade com desfoque; nunca troca instantânea
- Botões compactos: o rótulo só em hover e `:focus-visible`
- Passos (wizard): avançar entra pela direita, voltar entra pela esquerda
- Reordenar listas: cada linha anima até à nova posição
- Arrastar: os outros itens abrem espaço enquanto se arrasta
- Animações interrompíveis: reagem logo a partir do estado atual, sem saltos
- Apagar: o item sai animado, aviso «Apagado» com «Anular», e volta ao mesmo sítio
- Scroll e folhas: efeito elástico ao passar do limite
- Revelar conteúdo com máscaras
- Só computador: botão magnético (máx. 10 px) e spotlight do rato nos cartões
- Tudo respeita `prefers-reduced-motion`

## Fazer: princípios
- Encenar o foco: uma coisa principal por ecrã, o resto recua
- Lei de Fitts: alvos importantes grandes e perto do dedo (mínimo 44 px)
- Lei de Hick: menos opções por ecrã, decisão mais rápida
- Limiar de Doherty: resposta em menos de 400 ms; se demorar mais, mostrar esqueleto ou estado de carregamento

## Regra geral
- Cada animação tem de ter propósito: mostrar de onde vem, para onde vai, ou confirmar uma ação. Se for só decoração, tira-se.
- Animações curtas e discretas; respeitar sempre `prefers-reduced-motion`.

## Onde está na app
- Botões a encolher, pulse dos avisos, `.segment-pill`, `.reveal`, `.skeleton`: `src/index.css`
- Separadores com indicador a deslizar: `src/components/ui/SegmentTrack.tsx`
- Números a contar: `src/components/ui/NumeroAnimado.tsx`
- Esqueleto enquanto a IA trabalha: `src/components/ui/Esqueleto.tsx`
- Folhas elásticas: `sheetDrag` em `src/components/ui/BottomSheet.tsx`
