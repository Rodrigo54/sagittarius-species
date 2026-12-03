# Fenótipos de portrait: `fenotipos` no `portrait.json`

Relato de como o editor de aparência do jogo levou a um campo novo no `portrait.json` e das alternativas
descartadas no caminho.

## Ponto de partida

A pergunta foi "como funciona o fenótipo dos portraits?". O repositório não usava o termo. No editor de
aparência do governador, o jogo oferece cinco seletores: Fenótipo, Estilo de cabelo, Cores, Vestimenta e Estágio
de evolução. A leitura de `interface/customize_species_editors.gui`, `00_portraits_main.txt` e
`07_portraits_human.txt` da instalação do Stellaris mostrou de onde vem cada um:

- **Fenótipo** (`LEADER_SUB_PORTRAIT`) percorre os portraits listados no escopo do `portrait_groups`. Nos
  humanos vanilla são as etnias `human_female_01`..`05`.
- **Cores** percorre `character_textures` de um portrait. Nos humanos são as cores de olho de uma etnia.
- **Cabelo** e **Vestimenta** vêm de `attachment_selector`/`clothes_selector`, que o mod deixa em `"no_texture"`.
- **Estágio de evolução** vem do bloco global `portrait_evolution` (texturas com sufixo `_stage_1`, `_stage_2`,
  `_ascended`).

Como o gerador emitia um portrait por gênero com todas as variantes, o Fenótipo tinha uma opção só e as Cores
percorriam todos os indivíduos da espécie.

O `ssm_season_elves` já tinha uma divisão natural: no `geracaoArt`, as variantes 001–003 usam a referência de
primavera, 004–006 a de verão, 007–009 a de outono e 010–012 a de inverno, igual nos dois gêneros. A ideia foi
deixar o Fenótipo escolher a estação e as Cores escolherem o indivíduo dentro dela.

## Decisões

A forma foi fechada numa entrevista (`/questione-me`), uma decisão por vez:

1. **Lista explícita de índices por fenótipo** (`"primavera": ["001", "002", "003"]`). Foi descartada a contagem
   por bloco contíguo (`"primavera": 3`), mais curta e de validação trivial, em favor de aceitar fenótipos com
   índices não contíguos. Também foi descartado derivar o agrupamento da `referenceImage` de cada variante: não
   funcionaria em espécie `legado` e amarraria a estrutura do jogo a um detalhe da geração por IA.
2. **Um mapa só, para todos os gêneros**, em vez de um mapa por gênero no formato de `counts`. Evita repetir as
   listas; o custo é exigir a mesma quantidade de variantes em todo gênero quando `fenotipos` é declarado.
3. **ID derivado do nome** (`ssm_season_elves_male_primavera`), não numerado (`_male_01`..`_04`). Com ID
   numerado, reordenar os fenótipos mudaria em silêncio o que cada ID mostra em saves.
4. **Todos os fenótipos em `game_setup`, `pop`, `leader` e `ruler`**, seguindo o vanilla. `species` e `default`
   ficaram com o primeiro fenótipo do male, porque no escopo `species` o jogo usa só o primeiro portrait.
   Restringir a lista a `leader`/`ruler` deixaria pops e criação de império só com a primeira estação.
5. **Só o `ssm_season_elves`** recebe `fenotipos`. Agrupar outra espécie é decisão de conteúdo, espécie a espécie.

O `ssm_season_elves` ainda não tinha saído em release quando os IDs `_male_01`/`_female_01` dele deixaram de
existir, então nenhum save dependia deles.

## Detalhe de implementação

Sem `fenotipos`, o gerador trata a espécie como se tivesse um fenótipo único de sufixo `01`, calculado por
gênero. Na primeira versão, o fenótipo único usava a contagem do male para os dois gêneros, e a comparação com
a saída anterior acusou `ssm_knight` e `ssm_necron`, que têm quantidades diferentes por gênero (o knight,
21 male e 19 female). Com a
correção, as 20 espécies sem `fenotipos` geram `.txt` byte a byte iguais aos de antes.

## Validação

O Rodrigo conferiu o `ssm_season_elves` no jogo (via `bun run copy`) e os fenótipos funcionaram.
