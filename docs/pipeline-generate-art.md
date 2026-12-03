# Pipeline de geração de arte via IA (`bun run art`)

Caminho **alternativo/opt-in** pra produzir os PNGs de origem que o pipeline de portraits consome (ver
`docs/pipeline-portraits.md`) — em vez de arte desenhada à mão, gera via IA (ComfyUI local, modelo
**Flux.2 Klein** ou **Flux.3 Image Klein**, escolhido por espécie em `geracaoArt.modelo.familia`) a partir de
uma receita declarada em `geracaoArt` no `portrait.json` da espécie. Presente em 8 espécies (`ssm_astral`,
`ssm_claudebot`, `ssm_default`, `ssm_drakelings`, `ssm_mermaids`, `ssm_season_elves`, `ssm_timbot`,
`ssm_vargrosianos`, todas em `flux2`); as demais declaram `"legado": true` na raiz — arte que não passou
por este pipeline. Toda espécie declara uma das duas coisas: sem nenhuma, ou com as duas, o `portrait.json`
é recusado pelo schema.

**Qual família usar:**

- **Com referência (`referenceImage`): `flux2`.** O Flux.2 usa a referência para composição e paleta e impõe
  por cima o acabamento CGI limpo do mod. O Flux.3 reproduz o acabamento da referência, qualquer que seja:
  referência fotográfica sai fotográfica, render de metal gasto sai metal gasto.
- **Texto→imagem, sem referência: `flux3`.** Sem referência, o Flux.3 gera um estilo pintado próprio e segue o
  prompt (cabelo, olhos, tom de pele, roupa) com mais fidelidade que o Flux.2. Sem referência, porém, nada
  ancora composição e paleta entre as variantes de uma espécie.

Os testes que levaram a essa regra: `docs/history/2026-12-02-flux3-upsampler-e-referencia.md`.

**Quem roda `bun run art` (ou qualquer variante futura) é sempre o Rodrigo, nunca o Claude por conta
própria** — geração de imagem consome GPU local por vários segundos a minutos por variante, e rodar sem avisar
pode travar a máquina no meio de outra coisa. Claude pode editar `portrait.json`/prompts/pipeline, rodar
`--export-prompt` (não toca a GPU) e validações pontuais já combinadas explicitamente na conversa — mas
enfileirar geração de verdade no ComfyUI é decisão do Rodrigo, executada por ele.

## Interface de linha de comando

```
bun run art <slug> <male|female|genderless> [options]

  -n, --variante <NNN>   variante(s) a gerar; repetível e aceita lista por vírgula
                         (`-n 001,004 -n 007`). Padrão: todas as declaradas
  -s, --seed [N]         fixa a seed da variante e **sempre grava o resultado** no portrait.json:
                         um inteiro fixa aquele valor, `default` volta pra determinística
                         (apagando a chave), sem valor sorteia uma
  -p, --promote          promove o lote do gênero de staging pra assets/portraits/<slug>/
  -e, --export-prompt    imprime os prompts sem enfileirar nada no ComfyUI (não gasta GPU)
  -h, --help             mostra a ajuda
```

O parsing usa **`commander`** (padrão de CLI do repositório): os posicionais são declarados com `.argument()`,
o gênero é validado por `.choices()`, e as combinações inválidas de flags são declaradas com `.conflicts()` —
`--promote` com `--variante`, `--promote` com `--export-prompt`, `--seed` com `--export-prompt`. A única
validação que sobra em código é "`--seed` exige exatamente uma variante em `--variante`" (para **todas** as
formas da flag, `default` inclusive), porque depende da quantidade, não da presença das flags — e porque uma
seed descreve uma imagem só. `-v` fica deliberadamente livre pra um futuro `--verbose`/`--version`.

`--variante` acumula por repetição em vez de ser variádico (`<NNN...>`) de propósito: variádico engoliria os
posicionais escritos depois da flag.

## Peças do pipeline

- **`scripts/portrait-schema/`** — schema `zod` (`schema.ts`) que descreve o `portrait.json` **inteiro**
  (`name`/`rig`/`counts`/`modo`/`ancora` + `geracaoArt`), fonte de verdade única usada tanto por
  `generate-portraits` quanto por `generate-art`. `.strict()` em todo objeto — chave desconhecida é erro, não é
  ignorada em silêncio. `campos.ts` isola os campos de **dado** de cada seção (sem `template`/`extra`): é deles
  que sai o conjunto de caminhos interpoláveis, sem lista paralela. `vocabulario.ts` guarda os enums aceitos
  (etnia, cabelo, olho, corpo — cópia estática, não extraída ao vivo do ComfyUI; mais `ARQUETIPOS`, o arquétipo
  visual da espécie, sem relação com `species_class` do jogo, e `ESTADOS_TORSO`, o que cobre o tronco).
  `interpolacao.ts` é o motor de template (ver "Sintaxe de template" abaixo) e `templates.ts` valida a sintaxe
  de todo `template`/`extra` já na leitura do arquivo. `gerar-json-schema.ts` gera `portrait.schema.json` (via
  `z.toJSONSchema()` nativo do zod v4) — artefato derivado, associado em `.vscode/settings.json` pra
  autocomplete/validação do `portrait.json` direto no editor; rode de novo se `schema.ts` mudar.
- **`scripts/generate-art/base.json`** — **a fonte única de todo texto de prompt**. Nenhuma frase de prompt mora
  em TypeScript. Quatro seções: `fixed` (estilo de arte, pose, enquadramento de câmera, expressão facial —
  travados pra bater com o rig `ssm_shared`, evitando corte de braço/cabeça — e o negativo compartilhado de
  qualidade/anatomia), `templates` (o template default de cada seção), `vocabulary` (o texto de cada valor de
  enum, com os dois lados: `positive` e, quando há oposto claro, `negative`) e `order` (quais fragmentos entram
  no prompt e em que posição). Reposicionar um fragmento ou reescrever uma frase é editar JSON.
- **`scripts/generate-art/base.ts`** — schema `zod` do `base.json`, construído a partir dos vocabulários de
  `portrait-schema`: cada enum exige **uma entrada por valor** e `.strict()` recusa entrada sobrando. É o que
  garante que um valor novo em `ESTADOS_TORSO` não passe sem texto: falta de texto falha em `bun test` e em toda
  execução — inclusive `-e`, que não toca a GPU.
  Também confere as duas pontas da `order`: nenhuma entrada apontando pro vazio, nenhum texto órfão fora dela.
- **`scripts/generate-art/prompt-builder.ts`** — **motor**, sem texto de prompt: percorre `order` e resolve cada
  entrada (fixo, template de seção, `extra` de seção, ou texto de vocabulário do valor declarado). O peso de
  ênfase é escrito no próprio texto do `base.json`, com disciplina — só nas âncoras historicamente frágeis
  (`eyes.color`, `person.ethnicity`, posicionadas cedo pela `order`) e nas exclusões do negativo. Não depende de
  custom node externo — o texto pronto é injetado direto nos dois `CLIPTextEncode` do grafo (ver `workflow.ts`).
- **`scripts/generate-art/merge.ts`** — mescla `base` → override de gênero → override de variante, raso por
  seção; `extra` de cada seção concatena entre níveis (nunca "o último vence"), pra uma variante acrescentar um
  detalhe sem reescrever o texto da base.
- **`scripts/generate-art/validacao.ts`** — validação cruzada `portrait.json` × `base.json`, sobre **todas** as
  variantes de todos os gêneros declarados, mesmo quando a invocação pediu uma só (`-n 001`), e antes de
  enfileirar qualquer coisa. Duas regras: **cobertura** (todo campo declarado precisa ser referenciado por algum
  template/extra ativo ou posicionado como vocabulário na `order` — declarar `torso.secondary_color` sem que
  nada cite `<torso.secondary_color>` é erro, não uma cor que some em silêncio) e **obrigatoriedade**
  (placeholder fora de colchetes sem valor).
- **Templates do workflow ComfyUI (formato API)**, um por combinação de `familia`/`variant` que o schema aceita
  (`generate-art/index.ts` escolhe o arquivo pela chave `familia/variant`):

  | `familia`/`variant` | template | sampler | referência |
  | --- | --- | --- | --- |
  | `flux2/distilled` (padrão do Flux.2) | `ssm_species_portrait_workflow_distilled.json` | `Flux2Scheduler` + `CFGGuider`, 4 passos, CFG=1, negativo descartado por `ConditioningZeroOut` | `ReferenceLatent` encadeado |
  | `flux2/base` | `ssm_species_portrait_workflow.json` | idem, 20 passos, CFG=5, negativo real, ~5x mais lenta, para o lote final quando a qualidade extra compensar | `ReferenceLatent` encadeado |
  | `flux3/distilled` (única do Flux.3) | `ssm_species_portrait_workflow_flux3.json` | `KSampler` euler/simple, 16 passos, CFG=1, negativo descartado por `ConditioningZeroOut` | um `ReferenceMultiLatent` |

  Todos têm UNET/CLIP/VAE fixos (um único arquivo de cada instalado, sem checkpoint/LoRA configurável por
  espécie), latente vazio no `aspectRatio` da espécie, referência visual sem ControlNet/img2img/denoise e
  remoção de fundo com canal alfa. `scripts/generate-art/workflow.ts` clona o template e injeta o texto pronto,
  seed, `steps`/`cfg`/resolução e os nodes de referência — os `CLIPTextEncode` não compõem nada internamente. Os
  IDs fixos (`3` VAE, `4` positivo, `5` negativo, `6` latente, `17` SaveImage) são comuns aos três; o que muda
  por família é onde entram seed/steps/cfg (nodes `7`/`9`/`10` no Flux.2, `KSampler` `7` no Flux.3) e como as
  referências viram conditioning. `workflow.test.ts` roda os três templates reais pra pegar divergência entre
  arquivo e IDs.
  **No Flux.3**, todas as imagens de `referenceImage` entram num único `ReferenceMultiLatent`
  (`images.image0..N`, na ordem declarada; `resolution: "resize"` em 1 MP, lanczos), que anexa os latentes ao
  positivo e ao negativo de uma vez — padrão do template oficial "FLUX 3 Image Klein: editing". A saída
  `empty_latent` do node não é usada: ela copiaria o formato da referência, e o latente vem do `aspectRatio`.
  Na API do ComfyUI, as entradas dinâmicas desse node são serializadas como `pai.filho`
  (`"resolution.megapixels"`, `"images.image0"`). O peso relativo entre várias referências no Flux.3 ainda
  não foi medido.
  **No Flux.3, a referência define o acabamento.** O Flux.2 aplica o próprio estilo CGI por cima da referência;
  o Flux.3 herda o da imagem que recebe, mesmo com `referenceEnd` 0,5: uma referência quase fotográfica sai
  quase fotográfica, uma cel-shaded sai cel-shaded. Sem referência, ele gera um estilo pintado próprio. Por isso
  o `flux3` é a família para texto→imagem, e o `flux2` para quem declara `referenceImage` (ver "Qual família
  usar" no topo).
  **`modelo.referenceEnd` limita a referência ao começo do sampling, nas duas famílias.** Com a referência em
  todos os passos, o modelo tende a copiá-la: rosto, roupa, acabamento, cabelo e tom de pele saem dela, por mais
  que o texto peça outra coisa (nem `ReferenceLatent` nem `ReferenceMultiLatent` têm parâmetro de força). Com
  `referenceEnd` < 1, `recortarReferencia` (`workflow.ts`) passa o positivo com referência por um
  `ConditioningSetTimestepRange` de 0 a `referenceEnd` e o positivo só com texto (node `4`) por outro de
  `referenceEnd` a 1, e junta os dois num `ConditioningCombine` antes do `CFGGuider`/`KSampler`. No começo a
  referência fixa composição, pose, paleta e a feição geral; depois o texto define o indivíduo. Cortar cedo
  demais deixa o rosto quase todo a cargo do texto (nos elfos das estações, 0,35 saiu envelhecido; 0,5 é o valor
  em uso). O negativo segue com referência em todos os passos, sem efeito no CFG 1. Ausente (ou 1), o grafo é o
  mesmo de sempre, sem nó a mais. No Flux.2 distilled, com 4 passos, o corte é grosseiro: 0,5 deixa a
  referência em 2 passos.
  **No Flux.2, a ordem de `referenceImage` importa** (`workflow.ts`, montagem da cadeia): cada imagem gera um node
  `ReferenceLatent` novo que recebe a *conditioning já processada pela anterior* como entrada (`ReferenceLatent(N)`
  → `conditioning: ReferenceLatent(N-1)`), empilhando na lista `reference_latents` — não é uma mistura simétrica
  das N imagens, é uma cadeia onde a **primeira imagem entra mais cedo e observadamente domina mais** o
  resultado que as seguintes (confirmado em teste real com `ssm_mermaids`, duas referências de paleta bem
  diferente — a primeira da lista puxou mais o resultado). Mesma dinâmica de "o que vem primeiro pesa mais" que
  já vale pra texto (`docs/history/2026-08-08-generate-art-schema-proprio.md`), só que aplicada a imagem: ao
  declarar mais de uma referência por gênero, a ordem é decisão de peso relativo, não uma lista arbitrária —
  coloque a referência que deve dominar em primeiro lugar.
- **`geracaoArt` no `portrait.json`**: `base` (`species` e `fixed` — só aqui, ver abaixo —, `torso`, `eyes`/`hair`/`person`
  quando fixos pra toda espécie), `modelo` (**obrigatório**: `familia` `"flux2"` ou `"flux3"`, também
  obrigatória; `variant` `"distilled"` (padrão) ou `"base"` — só existe no `flux2`, e `flux3` + `"base"` é erro
  de validação; `steps`/`cfg`, com padrão por família/variante — `flux2` distilled 4/1, `flux2` base 20/5,
  `flux3` distilled 16/1 —, `aspectRatio` e `referenceEnd`, a fração inicial dos passos em que a referência
  age, padrão 1, ver acima; sem checkpoint/LoRA/sampler, ver `scripts/portrait-schema/schema.ts`),
  `male`/`female`/`genderless` (`referenceImage`
  como **lista** de imagens de referência/conceito por gênero + `variantes` nomeadas `"001"`..`"NNN"`, uma por
  indivíduo, contagem batendo exato com `counts.<gênero>` — conferido pelo schema via `.superRefine`). Cada
  variante aceita ainda um `referenceImage` próprio — uma **imagem só** (não lista), que substitui INTEIRA a
  lista do gênero só pra aquela variante, pro caso em que a referência do gênero puxa o resultado (ex.: formato
  de olho/visor) pra um lado que aquela variante especificamente não deve seguir e o texto sozinho não consegue
  vencer. `generate-art/index.ts` resolve isso por variante, dentro do loop de geração: cada imagem enviada ao
  ComfyUI é cacheada por caminho, então variantes que reaproveitam a mesma referência (a do gênero, ou coincidentemente o mesmo override) não reenviam o arquivo
  duas vezes. Cada variante aceita ainda um `seed` opcional (`noise_seed` do ComfyUI): a seed **da imagem que
  está em disco**
  naquela variante, gravada automaticamente por `--seed` (ver abaixo) ou colada à mão. Gravar é fixar — dali em
  diante, toda execução sem `--seed` reproduz aquela imagem. Precedência de **leitura** em `generate-art/index.ts`
  (`resolverSeed`, `generate-art/seed.ts`): `--seed` da CLI → `seed` da variante no `portrait.json` → seed
  determinística (`seedDeterministica`, hash de espécie+gênero+variante, o piso padrão quando nenhum dos dois
  está presente).
- **`--seed` é sempre uma declaração persistente** — não existe "seed só desta execução". As três formas geram a
  imagem e depois deixam o `portrait.json` descrevendo o que foi gerado:

  | invocação | seed usada | `variantes.NNN.seed` |
  | --- | --- | --- |
  | `-s 88767400` | 88767400 | passa a valer `88767400` |
  | `-s` (sem valor) | sorteada, mesma faixa de 32 bits da determinística | passa a valer a sorteada (é o *reroll*) |
  | `-s default` | determinística | a chave é **removida** (ou nada acontece, se já não existia) |
  | sem a flag | a do `portrait.json`, ou a determinística | intocado |

  Três invariantes sustentam isso. **(a)** A escrita acontece **depois** de o PNG existir em staging: se o ComfyUI
  falhar ou a execução for interrompida, o arquivo não é tocado — inclusive no `default`, em que a seed antiga
  sobrevive porque a imagem em disco ainda é a antiga. **(b)** `-s default` é idempotente: sem chave pra remover,
  `resolverSeed` colapsa a origem em `'deterministica'` e o arquivo não é reescrito, então rodar duas vezes não
  produz diff na segunda. **(c)** O campo descreve a imagem em disco, não a última coisa digitada na CLI — é o que
  o torna confiável pra reproduzir um retrato meses depois. A escrita parte do texto cru do arquivo
  (`generate-art/persistir-seed.ts`), nunca do objeto validado pelo zod — que reconstrói as chaves na ordem do
  *schema* e reordenaria o `portrait.json` inteiro; o diff sai com duas ou três linhas. Como `--seed` exige
  exatamente uma variante em `--variante`, cada execução mexe no máximo numa seed.
- **`--export-prompt`** — monta e imprime o prompt (positivo + negativo) de uma ou mais variantes sem enfileirar
  nada no ComfyUI, ciclo de debug instantâneo sem custo de GPU. Incompatível com `--seed` (nada é gerado, então
  não há seed a registrar) e com `--promote`.
- Skill dedicada pra preencher/ajustar `geracaoArt` de uma espécie via entrevista:
  `.claude/skills/gerar-art-portrait/` (`/gerar-art-portrait`).

## Sintaxe de template

O texto de cada seção do prompt é um **template**: um texto com buracos que o valor da variante preenche. É o
que faz `torso.primary_color: "Salmon"` virar *"top de escamas em salmon"* em vez de um `"salmon"` solto no meio
do prompt, largando pra IA decidir o que é salmon.

```jsonc
"torso": {
  "state": "CroppedSleeved",
  "template": "cropped fish-scale armor top in <torso.primary_color>, high-waisted waistband in <torso.secondary_color>"
}
```

Duas construções, só:

- **`<secao.campo>`** — injeta o valor daquele campo do objeto **já mesclado** (`base` → gênero → variante), o
  que permite o template morar na `base` e a cor vir da variante. Resolve em duas camadas: se o campo tem texto
  de vocabulário no `base.json`, sai o texto (`<person.gender>` com `"Male"` → `"man"`); senão sai o valor cru
  em minúsculas (`<hair.primary_color>` com `"Salmon"` → `"salmon"`). **Fora de colchetes o campo é
  obrigatório**: não estar declarado é erro nomeando a variante, não um prompt silenciosamente incompleto.
- **`[trecho]`** — segmento opcional, **aninhável**. Só entra se todos os placeholders diretos dele resolverem;
  senão some inteiro, preposição e tudo — `"[ with <hair.secondary_color> highlights]"` não deixa
  *"with  highlights"* pra trás. Cada segmento carrega a pontuação que o liga ao vizinho; sobra de vírgula nas
  **bordas** do texto é limpa, mas não existe limpeza no meio (é justamente o que os colchetes resolvem).

Não há sintaxe de escape: `<` e `[` soltos são erro de sintaxe. Nenhum texto do pipeline os usa literalmente.

Sem `template`, a seção usa o **default** de `base.json` — é assim que uma espécie que não precisa de texto
próprio ainda ganha cabelo, olhos e físico no prompt. Com `template`, o default daquela seção é substituído: o
que a espécie escreve é o que sai, então um template de `species` que queira manter o arquétipo precisa citar
`<species.archetype>` (é literalmente o que o default faz).

Além do `template`, toda seção aceita um **`extra`**: texto acrescentado logo depois do template daquela seção,
mesma sintaxe, com ou sem placeholder. Diferente do `template` (onde o nível mais específico vence), o `extra`
**concatena** entre `base` → gênero → variante — a base declara o traço da espécie e a variante acrescenta o
seu, sem reescrever o texto inteiro.

### `species` só existe na `base`

`species` descreve a **espécie inteira** (arquétipo visual + o texto que a diferencia das outras que
compartilham o mesmo arquétipo); `person`/`hair`/`eyes`/`torso` descrevem o **indivíduo** e variam por variante.
Por isso `species` só é aceita em `geracaoArt.base` — declará-la num bloco de gênero ou numa variante é erro de
`.strict()`, com a chave nomeada.

### `fixed` sobrescreve, só para uma espécie, um dos textos globais

`fixed.style`/`view`/`pose`/`expression`/`negative` (`base.json`) valem por padrão para **todas** as espécies —
é o que garante o mesmo enquadramento/pose/estilo de arte em todo o mod. Uma espécie cujo corpo não cabe nesse
texto genérico (ex.: um robô sem rosto humano) declara `geracaoArt.base.fixed.<chave>` com o texto próprio.

**A boca é decisão da espécie, não do global.** O `fixed.expression` de `base.json` descreve só a expressão
calma e o olhar para a câmera, sem nada sobre lábios ou sorriso: um "no smile" forte vale para uma espécie e
endurece o rosto de outra. Quem precisa travar a boca fechada (contra sorriso com dentes) declara o
`fixed.expression` inteiro com esse trecho. É o caso de `ssm_astral`, `ssm_default`, `ssm_drakelings`,
`ssm_mermaids`, `ssm_timbot` e `ssm_vargrosianos`, que carregam o texto com
`(lips fully closed, ..., no teeth visible:1.3)`. A lista contra sorriso do negativo continua global e só age na
variante `base` do Flux.2. Mesma sintaxe de interpolação de um `template` de seção, e
o mesmo comportamento de "nível mais específico vence" — texto **inteiro substituído**, nunca concatenado como
`extra`. Só existe em `geracaoArt.base`, pela mesma regra de `species`: um traço fixo vale pra espécie inteira,
não por gênero/variante. Chave ausente = usa o texto global de `base.json`, igual toda espécie que não declara
`fixed`.

### Onde cada validação mora

| validação | onde | quando |
| --- | --- | --- |
| sintaxe do template, caminho existente | schema `zod` (`portrait-schema/templates.ts`) | leitura de qualquer `portrait.json`, inclusive `bun run portrait` |
| cobertura de enum, `order` sem órfão | schema do `base.json` (`generate-art/base.ts`) | `bun test` e toda execução de `bun run art` |
| cobertura de campo, obrigatoriedade | `generate-art/validacao.ts` | antes de enfileirar, sobre todas as variantes de todos os gêneros |

Histórico do pipeline (bugs, decisões e configurações testadas, que não refletem o código atual):
`docs/history/2026-07-28-generate-art-v1.md`, `docs/history/2026-08-08-generate-art-schema-proprio.md`,
`docs/history/2026-12-02-flux3-klein.md` e `docs/history/2026-12-02-referencia-parcial.md`.

## Setup do ComfyUI local (Stability Matrix)

Modelos instalados, mapeamento de pastas e pegadinhas encontradas ao configurar o ambiente de geração local
(sessão de 2026-08-08, via skill `questione-me`).

### Ambiente

- **Instalação**: Stability Matrix em `D:\StabilityMatrix`, com o pacote ComfyUI em
  `D:\StabilityMatrix\Packages\ComfyUI` (v0.31.0 na instalação, frontend/templates atualizados — já tinha
  suporte nativo a modelos recentes).
- **GPU**: NVIDIA RTX 3060, **12GB VRAM** (Ampere — evitar formatos otimizados só pra Blackwell, como NVFP4, a
  não ser via dequant por software).
- **Python do ComfyUI**: `D:\StabilityMatrix\Packages\ComfyUI\venv\Scripts\python.exe` (venv próprio, separado
  do Python de sistema).
- **Servidor**: roda em `http://127.0.0.1:8188` (inicia/reinicia pela própria UI do Stability Matrix, aba do
  pacote ComfyUI).
- **Launch args**: `--preview-method auto`, `--use-pytorch-cross-attention`; sem `--lowvram`/`--cpu`/`--directml`
  — o gerenciamento automático de VRAM do ComfyUI (offload pra RAM) dá conta sem precisar mexer nessas flags.
- **Hugging Face**: usuário autenticado via `hf`/`huggingface-cli`. A variável de ambiente de usuário
  `HF_HOME=D:\.cache\huggingface` move o cache inteiro do HF para fora do perfil, então o token fica em
  `D:\.cache\huggingface\token` (não em `~/.cache/huggingface/`), visível tanto pro Python de sistema quanto pro
  venv do ComfyUI. **Login ≠ acesso a repositório gated** — mesmo
  autenticado, é preciso visitar a página do modelo gated no site e clicar em "Agree and access repository"
  manualmente antes de baixar (caso de `black-forest-labs/FLUX.1-dev`).

### Comfy MCP (tools do ComfyUI dentro do Claude Code)

O **Comfy MCP local** (`https://github.com/Comfy-Org/comfy-mcp`) expõe o ComfyUI como tools de MCP — buscar
modelos e templates, validar e submeter workflows, acompanhar a fila, puxar os outputs. É um servidor stdio que
não fala com o ComfyUI direto: ele envolve o `comfy-cli`, e é o `comfy-cli` que chega no servidor
`127.0.0.1:8188` descrito acima.

- **Instalação**: `uv tool install comfy-mcp` e `uv tool install "comfy-cli>=1.14.0"` (1.14.0 é o piso de versão
  que o servidor exige). Os executáveis ficam em `C:\Users\rodrigo\.local\bin\` (`comfy-mcp.exe`, `comfy.exe`).
  Cada um no seu venv isolado do `uv`, sem misturar dependências com o venv que o Stability Matrix gerencia.
- **Workspace**: `comfy set-default D:\StabilityMatrix\Packages\ComfyUI` aponta o `comfy-cli` pra instalação do
  Stability Matrix, em vez de ele criar um workspace próprio com um segundo ComfyUI.
- **Registro no Claude Code**, em escopo `user` (vale em qualquer projeto, não só neste repo):

  ```bash
  claude mcp add comfy-mcp -s user -e "COMFY_BIN=C:\Users\rodrigo\.local\bin\comfy.exe" \
    -- "C:\Users\rodrigo\.local\bin\comfy-mcp.exe"
  ```

  `COMFY_BIN` é obrigatório aqui: o cliente MCP lança o servidor com um ambiente mínimo, que não inclui o `PATH`
  do shell, então sem o caminho absoluto o servidor sobe e completa o handshake mas toda tool falha com
  "`comfy` not found on PATH".
- **Quem sobe o ComfyUI é o Rodrigo, pela UI do Stability Matrix** — não a tool `launch_comfyui`. O venv do
  `comfy-cli` não tem torch, então quem tem que iniciar o processo é o venv do próprio pacote. Enquanto o
  servidor estiver desligado, as tools que dependem dele (`server_info`, `run_workflow`, `generate_image`)
  falham; as offline (ler notas e slots de um workflow, por exemplo) continuam valendo.
- **`COMFY_API_KEY` não está configurada**, de propósito: ela só é necessária pros nós de partner-API (Seedream,
  Kling, Nano Banana, Veo e afins), que gastam créditos da Comfy. O pipeline deste repo é Flux Klein local.

Vale aqui a mesma regra do `bun run art` (topo deste documento): **enfileirar geração de verdade é decisão do
Rodrigo**, inclusive pelas tools do MCP, que consomem a mesma GPU.

### Mapeamento de pastas de modelo (Stability Matrix ↔ ComfyUI)

O ComfyUI já reconhece essas pastas nativamente, sem precisar editar `extra_model_paths.yaml`:

| Tipo de arquivo | Pasta |
|---|---|
| Checkpoints "tudo em um" (unet+clip+vae juntos) | `Models/StableDiffusion/` |
| UNET/diffusion model isolado (`.safetensors` ou `.gguf`) | `Models/DiffusionModels/` |
| Text encoders (CLIP, T5, Qwen — `.safetensors` ou `.gguf`) | `Models/TextEncoders/` |
| VAE | `Models/VAE/` |
| LoRA | `Models/Lora/` |

**Workflows que devem aparecer na aba "Workflows" da UI do ComfyUI** vão em
`Packages/ComfyUI/user/default/workflows/` — **não** em `D:\StabilityMatrix\Workflows` (essa pasta existe mas
não é usada pelo painel nativo do ComfyUI). Templates oficiais prontos (ponto de partida útil pra qualquer
modelo novo) ficam em `Packages/ComfyUI/venv/Lib/site-packages/comfyui_workflow_templates_json/templates/*.json`.

### Modelos instalados

Todos com geração de imagem confirmada.

**1. Flux.1 Schnell** — checkpoint tudo-em-um `Models/StableDiffusion/flux_schnell.safetensors` (17GB, fp8).
Rápido (1-4 passos), licença Apache 2.0 (uso comercial ok). Workflow: `flux_schnell_teste.json`.

**2. Flux.1 Dev (via GGUF)** — UNET `fluxDevQ5KMGGUFQuantizationA_v10.gguf` (Q5_K_M, 8.4GB) + CLIP-L
`clip_l.safetensors` (246MB, de `comfyanonymous/flux_text_encoders`) + T5-XXL
`t5-v1_1-xxl-encoder-Q4_K_M.gguf` (2.9GB, de `city96/t5-v1_1-xxl-encoder-gguf`) + VAE `ae.safetensors` (335MB,
de `black-forest-labs/FLUX.1-dev`, **gated**, licença não-comercial). Exige custom node `ComfyUI-GGUF` (git
clone em `custom_nodes/` + `pip install -r requirements.txt`, reiniciar o ComfyUI pra carregar). Melhor
qualidade/prompt-following que o Schnell, mas mais lento (20 passos) e não-comercial. Workflow:
`flux_dev_gguf_teste.json` (montado manualmente — não existe template nativo pra unet+clip em GGUF combinados).

**3. Z-Image Turbo** — UNET `z_image_turbo_int8_convrot.safetensors` (6.2GB) + text encoder
`qwen_3_4b_fp8_mixed.safetensors` (5.6GB) + VAE `z_image_ae.safetensors` (335MB, renomeado de `ae.safetensors`
pra não colidir com o VAE do Flux.1). Fonte pública `Comfy-Org/z_image_turbo`, suporte nativo, sem custom node.
Workflow: `z_image_turbo_int8_teste.json`.

**4. Flux.2 Klein 4B (Base + Distilled)** — família `flux2` do pipeline `bun run art` deste repo. UNET Base
`flux-2-klein-base-4b.safetensors` (7.75GB, 20 passos, CFG=5 real, aceita prompt negativo) e UNET Distilled
`flux-2-klein-4b.safetensors` (7.75GB, 4 passos, CFG=1, bem mais rápido); text encoder compartilhado
`qwen_3_4b_fp4_flux2.safetensors` (3.85GB); VAE compartilhado `flux2-vae.safetensors` (335MB). Fonte pública
`Comfy-Org/flux2-klein`, suporte nativo, sem custom node. Workflows de teste: `flux2_klein_base_4b_teste.json`,
`flux2_klein_distilled_4b_teste.json`, `flux2_klein_compare_teste.json` (roda Base+Distilled juntos com o mesmo
prompt, pra comparar lado a lado). **Gotcha:** o template oficial combinado vem com o ramo Distilled em
`"mode": 4` (bypass) tanto no nó do subgrafo quanto no `SaveImage` — ao extrair um workflow isolado só do
Distilled, precisa virar `"mode": 0` nos dois nós, senão o ComfyUI recusa com "workflow não contém nenhum nó de
saída". Licença Apache 2.0 (Klein 4B).

**5. Flux.3 Image Klein (Distilled, int8)** — família `flux3` do pipeline `bun run art`. UNET
`flux3-image-klein-int8-convrot.safetensors` (5.43GB) em `Models/DiffusionModels/`, text encoder
`qwen3vl_4b_int8_convrot.safetensors` (4.52GB, tipo `flux3` no `CLIPLoader`) em `Models/TextEncoders/`, e o
mesmo VAE `flux2-vae.safetensors` do Flux.2. Fonte `black-forest-labs/flux-3-image-klein-comfy` (**gated**),
suporte nativo no ComfyUI desde a v0.41, sem custom node. Só a distilled está instalada (16 passos, CFG=1); a
base e os pesos bf16/nvfp4 do mesmo repositório não são usados. O prompt upsampler oficial
`qwen3.5_9b_flux3_prompt_upsampler_w4a8.safetensors` (6,7GB, `Models/TextEncoders/`, nó `TextGenerateV2`) está
instalado só para testes e fica fora do pipeline. Sem referência, não muda o acabamento, mas faz o Flux.3
seguir o prompt com mais fidelidade; com referência, o system prompt de edição da BFL manda preservar
identidade e roupa da imagem recebida, e o ganho some. Roda na RTX 3060 (pesos
int4, ativação int8). Workflows de teste: `flux2_vs_flux3_klein_teste.json`,
`amostra_elfos_estacoes_flux2_vs_flux3.json` (Flux.2 distilled × Flux.3 com o mesmo prompt, seed e referência,
lado a lado), `teste_upsampler_elfos.json` (upsampler × referência), `teste_flux3_ref_flux2.json` (Flux.3 com
uma saída do Flux.2 como referência), `teste_forca_latente_flux3.json` (latente da referência × força) e
`teste_default_flux3.json` (`ssm_default` male 001, Flux.3 × Flux.2).
**Licença: FLUX Kommunity License v1.0** (não Apache) — uso não comercial, ou uso comercial das imagens
geradas por quem fatura menos de US$ 5 milhões/ano; as imagens geradas (Output) não são obra derivada e a BFL
não reivindica propriedade sobre elas. Obrigações da seção 2.e: aplicar filtro de conteúdo **ou** revisar as
imagens antes de publicar (a revisão manual de todo retrato antes do `--promote` cumpre isso), e informar que a
imagem foi gerada por IA onde a lei exigir. Proíbe usar as imagens pra treinar/melhorar outro modelo de IA
parecido (4.b). Revogável mediante aviso (8.b).

### Modelos adicionais disponíveis (fora do pipeline atual)

Snapshot do que mais está instalado localmente (`GET /object_info/CheckpointLoaderSimple` e `.../LoraLoader` em
`http://127.0.0.1:8188`, com o ComfyUI rodando) — checkpoints/LoRAs de um pipeline SDXL clássico anterior (ver
`docs/history/2026-07-28-generate-art-v1.md`), não usados pelo pipeline Flux Klein atual, mas ainda no disco
e disponíveis caso um trabalho futuro precise de outro modelo. Pra atualizar esta lista, rode as mesmas duas
chamadas de novo e reescreva as seções abaixo; não há script dedicado pra isso.

Separado em "uso geral" e "ignorados por padrão" por uma convenção deste documento: checkpoints/LoRAs com nome
claramente de conteúdo adulto ou de likeness de celebridade só entram numa configuração se o usuário pedir
explicitamente.

**Checkpoints (`models/checkpoints/`) — uso geral:** `ProtoGen_X3.4.safetensors`, `aresMix_v02.safetensors`,
`dungeonsAndDiffusion_v3.safetensors`, `flux_schnell.safetensors`, `icbinpICantBelieveIts_mid2024.safetensors`,
`jimEIDOMODE_version10.ckpt`, `juggernautXL_ragnarokBy.safetensors`, `mahuaXLTurbo_v20.safetensors`,
`mahuaXLTurbo10_v10.safetensors`, `majicmixAlpha_v20.safetensors`, `pilgrim2DSDXL_v60.safetensors`,
`pilgrimBASESDXL_v4GMG.safetensors`, `pilgrimMidjourney_v20.safetensors`, `pilgrimUnrealSDXL_v10.safetensors`,
`protovisionXLHighFidelity3D_releaseV660Bakedvae.safetensors`, `revAnimated_v2Rebirth.safetensors`,
`sdXL_v10RefinerVAEFix.safetensors`, `silverstarXL_v6.safetensors`, `silverstarXLFantasy_v4.safetensors`,
`tamarinXL_v10.safetensors`, `turboDiffusionXL_v12.safetensors`, `v2-1_768-ema-pruned.safetensors`,
`wildcardxXLFusion_fusionOG.safetensors`.

**Checkpoints ignorados por padrão** (conteúdo adulto/mature pelo nome): `airfucksBruteMix_v10.safetensors`,
`airfucksWildMix_v10.safetensors`, `homosomnium_v10.safetensors`, `homoveritas_v40.safetensors`,
`maturemalemix_v14.safetensors`, `virileFantasy_v11.safetensors`, `virileFusion_v10.safetensors`,
`virileMotion_v10.safetensors`, `virileReality_v10.safetensors`.

**LoRAs (`models/loras/`) — uso geral:** `DetailedEyes_V3.safetensors`, `EasyMalePortrait.safetensors`,
`Elf_Ears-000009.safetensors`, `Fantasy_Races_XL.safetensors`,
`LoRa_mermaid_dataset_bt04_ep016_09200_768_dim064_a032_LR00020_snr05_noise00_del.safetensors`,
`Perfect_Eyes.safetensors` (SD1.5 — não usar com checkpoint SDXL), `PerfectEyesXL.safetensors` (SDXL),
`add_detail.safetensors`, `epi_noiseoffset2.safetensors`, `merman.safetensors`.

**LoRAs ignorados por padrão** (likeness de celebridade pelo nome): `DylanSprayberryKM.safetensors`,
`anthonysemerad.safetensors`, `antonioostevens.safetensors`, `charlieputh.safetensors`, `harrystyles.safetensors`,
`jakipzxxx.safetensors`, `jimwookkim.safetensors`, `nicholasgalitzine.safetensors`, `noahcentineo.safetensors`,
`rhysmigu3l.safetensors`, `sebastian_bonnet-v1.safetensors`, `sebastiancroft.safetensors`,
`troyesivan.safetensors`, `zaynmalik.safetensors`.

### Metodologia reutilizável (receita pra instalar um modelo novo)

1. **Procure suporte nativo antes de qualquer coisa**: `grep` por `comfy/supported_models.py`,
   `comfy/model_detection.py`, `comfy_extras/*` e a pasta de templates oficiais pelo nome do modelo. Muitas
   vezes já existe suporte + template pronto, sem precisar de custom node.
2. **Confira se o repositório HF é gated antes de planejar downloads**: `HfApi().model_info(repo).gated`. Login
   não é acesso — repositórios gated exigem clicar em "Agree and access repository" no site, mesmo autenticado
   via CLI. Pra conferir o download, peça o SHA-256 autenticado (`HfApi().get_paths_info(repo, paths)` →
   `.lfs.sha256`): a API pública (`/api/models/<repo>/tree`) devolve o hash de repositório gated mascarado como
   `****`.
3. **Calcule o orçamento de VRAM** somando as precisões escolhidas de unet + text encoder + vae contra o teto
   de 12GB da 3060. O ComfyUI faz offload automático pra RAM quando não cabe, mas fica bem mais lento — vale a
   pena escolher quantização pra caber quando existir opção.
4. **Arquivos vão nas pastas nativas** (tabela acima) — não precisa editar `extra_model_paths.yaml`.
5. **Workflows visíveis na UI** vão em `Packages/ComfyUI/user/default/workflows/`.
6. **Ao adaptar um template oficial**: sempre confira se o `widgets_values` dos nós loader bate com o nome real
   do arquivo em disco (templates costumam referenciar um nome ligeiramente diferente do que acabou salvo,
   especialmente quando o arquivo já veio importado por outra ferramenta ou foi renomeado pra evitar colisão).
7. **Cuidado com `"mode"` nos nós** ao extrair um pedaço de um template com múltiplas variantes — alguns vêm com
   ramos desativados via `mode: 4` (bypass). Um nó de saída bypassado produz exatamente o erro "workflow não
   contém nenhum nó de saída".
8. **Custom node novo → reiniciar o ComfyUI** antes de tentar usar (não é hot-reload).
9. **Downloads grandes**: rodar em background e monitorar via tamanho do arquivo `.incomplete` no cache do HF
   (`$HF_HOME/hub/models--ORG--REPO/blobs/*.incomplete`, ou seja `D:\.cache\huggingface\hub\...`) — evita
   bloquear a conversa esperando.

Nenhuma informação sensível (tokens, senhas) fica registrada aqui — só o fato de que a autenticação HF já está
configurada e onde.
