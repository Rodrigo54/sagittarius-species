# Flux.3: com referência copia o acabamento, sem referência segue melhor o prompt

Sessão de 2026-12-02, continuação de `2026-12-02-referencia-parcial.md`.

## O ponto de partida

Nos elfos das estações, o Flux.3 copiava as referências do Codex e perdia a textura CGI do Flux.2; a espécie já
tinha voltado para `flux2`. A pergunta era se valia continuar investindo no Flux.3 para espécies novas.

## O suspeito principal

A documentação da BFL (Black Forest Labs) diz para rodar sempre o prompt upsampler (`flux-3-image-klein-pup`,
Qwen3.5 9B): o Klein foi treinado nas legendas que ele escreve. Os templates oficiais do ComfyUI o trazem num
`TextGenerateV2`; o nosso workflow não. Mandamos tags de SDXL com pesos direto ao text encoder. Era a única
diferença documentada entre o nosso uso e o oficial, então virou o primeiro experimento.

O w4a8 (6,7 GB) foi instalado em `Models/TextEncoders/`. O download pelo `huggingface_hub` rendia ~0,5 MB/s; o
arquivo veio pelo navegador, conferido contra o SHA-256 da API autenticada. Roda na RTX 3060.

## Os testes

Todos com a seed determinística do pipeline e workflows de UI gerados por script, salvos em
`user/default/workflows/` do ComfyUI. RMSE de pixels contra a referência (ImageMagick, 256×384; maior = mais
diferente).

**Grade upsampler × referência** (`teste_upsampler_elfos.json`, primavera 001, `referenceEnd` 0,5). RMSE total,
male · female:

| Caso | Sem upsampler | Com upsampler |
| --- | --- | --- |
| Flux.3 sem referência | 0,299 · 0,232 | 0,304 · 0,231 |
| Flux.3 ref Codex | 0,169 · 0,181 | 0,157 · 0,184 |
| Flux.2 ref Codex | 0,118 · 0,153 | — |

O upsampler não mudou o acabamento. Sem referência, na avaliação do Rodrigo, fez o Flux.3 seguir melhor o
prompt. Com referência, o system prompt de edição da BFL escreve *"… of the forest elf from the first image …
preserving … identity, outfit"*, e o ganho some. O acabamento acompanhou a referência: sem ela, o Flux.3 sai
pintado; com o Codex, quase fotográfico; com os Elfos Verdes, quase cel-shaded. O Flux.2, com a mesma
referência, impõe o próprio CGI.

**Saída do Flux.2 como referência do Flux.3** (`teste_flux3_ref_flux2.json`): o acabamento do Flux.2 veio junto
(RMSE 0,110 contra a saída do Flux.2), com tecido e couro mais detalhados, mas o mesmo rosto, roupa e pose.

**Força da referência** (`teste_forca_latente_flux3.json`): o custom node ReferenceLatentPlus, fora do registro
do Comfy, só multiplica o latente da referência. Reproduzido com `LatentMultiply` nativo (força 1 idêntica ao
`ReferenceMultiLatent`), as forças 0,7 · 0,5 · 0,3 deram RMSE 0,179 · 0,188 · 0,200 contra 0,169: a imagem só
escureceu, sem soltar rosto, roupa ou acabamento.

**Outra espécie** (`teste_default_flux3.json`, `ssm_default` male 001, receita da espécie): a referência é um
render CGI do próprio mod, e o Flux.3 saiu como um clone dela, com o metal gasto e a pele texturizada. O Flux.2
reinterpretou no visual limpo do mod, quase idêntico ao `001.png` aprovado. O comportamento é do Flux.3, não das
referências do Codex.

## A decisão

Com referência, `flux2`; texto→imagem sem referência, `flux3`. O Flux.2 impõe o acabamento do mod por cima da
referência; o Flux.3 reproduz o dela, mas sem referência segue o prompt com mais fidelidade. Os elfos das
estações, que usam referência, seguem em `flux2`. O Flux.3 encadeado depois do Flux.2 custa duas gerações por
retrato e acrescenta só material, não estilo. O upsampler fica instalado para testes, fora do pipeline.

Ficaram sem teste: o Flux.3 Base (CFG real, negativo), um LoRA de estilo, o Untwisting RoPE (custom node de
atenção, só para Flux/Flux.2) e dizer o papel da referência no prompt.
