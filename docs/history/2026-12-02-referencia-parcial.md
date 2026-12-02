# A referência passa a agir só no começo do sampling (`modelo.referenceEnd`)

Relato de por que o pipeline ganhou um corte na referência por passos, de como ele começou fixo no Flux.3 e
virou o campo `modelo.referenceEnd`, configurável nas duas famílias, e dos caminhos testados no caminho.

## O problema

A primeira espécie criada direto no Flux.3 foi a dos elfos das estações (`ssm_season_elves`): 4 estações × 3
indivíduos por gênero, cada estação com a sua imagem de referência (geradas pelo Codex com a ferramenta de
imagem da OpenAI). A amostra saiu praticamente idêntica à referência, nos três indivíduos de cada estação.

Duas tentativas pelo prompt não resolveram:

1. O texto da roupa descrevia a referência ponto por ponto (gola, bordado, fivela, pingente), escolha feita
   para texto e imagem não brigarem. Para um modelo de edição, isso equivale a pedir "não mude nada".
2. Reescrito como tema da estação (tipo de peça, paleta, motivo), com cada indivíduo sorteando peça, motivo e
   enfeite diferentes e uma frase pedindo um indivíduo distinto, o resultado continuou idêntico à referência.

Conclusão: o que dita a imagem é a referência. O Flux.3 Klein é um modelo de edição e trata a referência como
a imagem a editar; o `ReferenceMultiLatent` não tem parâmetro de força.

## O teste

Um workflow de UI gerado por script (`teste_forca_referencia_elfos`) rodou a primavera 001, male e female, com
o prompt real do pipeline e a mesma seed, em cinco versões. A semelhança com a referência foi medida por RMSE
de pixels (ImageMagick, as duas imagens reduzidas a 256×384; maior = mais diferente):

| Versão | male | female |
| --- | --- | --- |
| Flux.2 distilled, referência em todos os passos | 0,079 | 0,149 |
| Flux.3, referência em 0,25 MP | 0,103 | 0,145 |
| Flux.3, referência em 1 MP (o pipeline até então) | 0,157 | 0,162 |
| Flux.3, referência só nos 35% iniciais | 0,189 | 0,190 |
| Flux.3 sem referência | 0,308 | 0,232 |

- O Flux.2 copiou ainda mais: trocar de família não resolvia.
- Reduzir a referência para 0,25 MP não ajudou, ao contrário do esperado.
- Limitar a referência aos passos iniciais foi a única variação com referência que se afastou dela.

O RMSE mede posição e cor, não identidade nem qualidade. A escolha foi visual: o Rodrigo preferiu a versão com
a referência só nos 35% iniciais.

## Primeira decisão: 0,35 fixo no Flux.3

Valor fixo de 0,35 para todas as espécies em `flux3`, como constante em `workflow.ts`, em vez de um campo
configurável por espécie. Na época, `ssm_season_elves` era a única espécie em `flux3`, então nenhuma geração já
aprovada mudou. O Flux.2 ficou de fora: só o Flux.3 tinha sido testado.

## 0,35 envelheceu os rostos

Com 0,35 no pipeline, a amostra dos elfos das estações (primavera 001, 002, 003 e outono 007) saiu com os
indivíduos envelhecidos e feios. Pedir juventude e beleza no `person.extra` da espécie e tirar o trecho de boca
fechada do `fixed.expression` global (ver o commit do mesmo dia) não bastou. Com só 35% dos passos de
referência, o rosto fica quase todo a cargo do texto. O corte subiu para 0,5.

## Os elfos voltam para o Flux.2, e o corte vira campo

O Rodrigo notou que o Flux.3 segue a referência a ponto de perder o que ele valoriza no Flux.2: a textura CGI e
o respeito ao cabelo e ao tom de pele pedidos no texto. Um segundo teste (`teste_flux2_referencia_50`, primavera
001 e 002, male e female) comparou o Flux.2 distilled e o Flux.3, os dois com a referência só na metade inicial:

| Caso | RMSE total (Flux.2 · Flux.3) | RMSE do rosto | Saturação média |
| --- | --- | --- | --- |
| male 001 | 0,118 · 0,169 | 0,360 · 0,350 | 0,366 · 0,308 |
| male 002 | 0,140 · 0,166 | 0,394 · 0,369 | 0,385 · 0,321 |
| female 001 | 0,172 · 0,179 | 0,338 · 0,293 | 0,407 · 0,324 |
| female 002 | 0,133 · 0,140 | 0,298 · 0,283 | 0,451 · 0,314 |

As referências do Codex têm saturação 0,27–0,28. O Flux.3 ficou perto disso, herdando o acabamento quase
fotográfico delas; o Flux.2 aplicou o próprio estilo, com cor mais limpa e saturada, e se afastou mais no rosto
em três dos quatro casos, mantendo a composição. Os elfos voltaram para `flux2`.

Com o corte servindo às duas famílias, a constante fixa do Flux.3 virou o campo opcional
`geracaoArt.modelo.referenceEnd` (0 < x ≤ 1), aplicado por `recortarReferencia` no `workflow.ts`. Ausente, vale
1: as espécies que já geravam continuam com a referência em todos os passos e as seeds aprovadas reproduzem as
mesmas imagens. Os elfos declaram `referenceEnd: 0.5`.
