# O room_selector do mod substituía o do jogo

Relato de como um pedido simples (tirar os fundos de `city_sets` do mod do alcance da IA) revelou que o
`ssm_room_textures.txt` nunca tinha funcionado como a documentação dizia, e da correção que saiu disso.

## O pedido e a primeira tentativa

O objetivo era impedir que impérios de IA usassem os 100 fundos do mod. As entradas do `game_setup` passaram de
`always = yes` para `is_ai = no`. A premissa vinha de um comentário presente em vários mods de fundos: o trigger
do `game_setup` roda "com um escopo de país limitado; espécie e governo definidos, mas o país ainda não existe".
O `triggers.log` do jogo confirma que `is_ai` existe e aceita escopo `country`, mas nem o vanilla nem os mods
instalados usavam esse trigger nesse bloco.

No jogo, o `error.log` não acusou erro de escopo, e um império de IA apareceu com o fundo preto: só a camada da
cidade (a "janela" do quarto) ficava visível. A leitura inicial foi que o `is_ai = no` passava na criação, quando
todo país ainda "não é IA", e era reavaliado ao desenhar o retrato, já com o país real. A afirmação de que voltar
para `always = yes` resolveria o fundo preto estava errada: o Rodrigo confirmou que o fundo preto já acontecia
antes da mudança.

## O default que só mascarou

O `error.log` trazia desde antes o aviso `Missing default texture in texture selector ... ssm_room_textures.txt`.
Acrescentar `default = "default_room"` fez o aviso e os fundos pretos sumirem, mas todos os impérios de IA passaram
a exibir o mesmo `default_room`. O padrão só tinha trocado o sintoma.

## A causa: o seletor não é mesclado

A documentação dizia que o `room_selector` era mesclado por chave entre arquivos de
`gfx/portraits/asset_selectors/`. Três evidências mostram que ele é substituído:

- Os quatro mods de fundos instalados (gsm2, socool, evolved, dr) copiam o seletor vanilla inteiro, com as
  entradas `personality_*`, o bloco `ruler` e os fundos de impérios caídos. Ninguém faria isso se houvesse mescla.
- Nenhuma das 32 DLCs traz seletor próprio. Os fundos delas (`aquatics_room`, `toxoids_room`, `nomads_*` etc.)
  estão todos no `room_textures.txt` vanilla, que a Paradox edita a cada lançamento.
- `gfx/portraits/portraits/00_portraits_main.txt` referencia um único objeto, `room_texture_selector = "room_selector"`.

Com o arquivo do mod carregando depois do vanilla, o jogo via um seletor só com os 100 fundos do mod, sem
`default` e sem `ruler`. Isso explica os três comportamentos observados: IA sorteando só fundos do mod, fundo
preto onde o fundo não resolvia, e o `default_room` uniforme depois do `default` com `is_ai = no`.

## Decisões

- **Seletor completo, mantendo o nome `ssm_room_textures.txt`.** O arquivo gerado é o seletor vanilla mais as
  entradas do mod, como fazem os outros mods de fundos. Substituir pelo nome `room_textures.txt` foi considerado;
  a escolha foi manter o prefixo do mod e depender da ordem alfabética de carregamento.
- **Snapshot versionado.** `bun run extract-vanilla` copia o seletor da instalação para
  `scripts/vanilla-room-selector.txt`, seguindo o padrão do `vanilla-keys.json`. `bun run rooms` fica reproduzível
  sem o jogo instalado, e cada patch da Paradox aparece como diff no snapshot.
- **Inserção textual, não parser.** As entradas entram antes da chave que fecha o `game_setup`. Um parser e
  serializador de Clausewitz para triggers arbitrários seria código a manter para um arquivo que só precisa ganhar
  linhas.
- **Espaços normalizados, conteúdo intacto.** A primeira versão copiava o vanilla byte a byte, mas ele indenta com
  tab, mistura espaço e tab no alinhamento do `=` e numa indentação, e o `.editorconfig` do repositório pede 2
  espaços em `.txt`. O gerador reindenta pela profundidade das chaves e colapsa o alinhamento; o snapshot continua
  sendo cópia literal do jogo.
- **A IA pode usar os fundos do mod (`always = yes`).** O trigger do `game_setup` não distingue jogador de IA na
  criação, e nenhum trigger lê o fundo atual de um império. Um evento com `room_name_override` teria de trocar o
  fundo de todas as IAs, inclusive as que tinham fundos vanilla, por isso ficou de fora.

## Fora do escopo

Os PNGs do mod têm 952×341, enquanto o jogo declara quartos de 952×340. Nada observado apontou para essa diferença,
e ela ficou pendente.
