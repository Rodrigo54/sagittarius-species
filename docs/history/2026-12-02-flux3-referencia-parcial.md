# Flux.3: a referência passa a agir só nos 35% iniciais dos passos

Relato de por que o `workflow.ts` limita a referência do Flux.3 ao começo do sampling, e dos caminhos testados
antes de chegar nisso.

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

## A decisão

Valor fixo de 0,35 para todas as espécies em `flux3`, como constante em `workflow.ts`, em vez de um campo
configurável por espécie. Na época, `ssm_season_elves` era a única espécie em `flux3`, então nenhuma geração já
aprovada mudou. O Flux.2 ficou de fora: só o Flux.3 foi testado, e com os 4 passos da distilled do Flux.2 um
corte em 35% cairia em um ou dois passos.
