# Limites da descrição do Workshop

Relato de como o publish da 1.17.0 falhou por causa do tamanho da descrição e das regras que vieram disso.

## A falha

O primeiro `bun run publish-workshop` da 1.17.0 subiu o conteúdo inteiro (ManifestID `5258601988793389018` no
`bin/steamcmd/logs/workshop_log.txt`) e falhou no commit do item:

```
Committing update...ERROR! Failed to update workshop item (Invalid Parameter).
```

O `steamcmd` não diz qual parâmetro. A descrição era a suspeita, porque tinha crescido desde a release anterior.
Medida já convertida para BBCode:

| Versão do `description.md` | Caracteres | Bytes UTF-8 | Resultado |
|---|---|---|---|
| `main` (publicada na 1.16.1) | 7775 | 7917 | publicou |
| `develop` com a entrada do Season Elves | 8060 | 8206 | — |
| com a frase do fenótipo do Season Elves | 8114 | 8260 | `Invalid Parameter` |

Os 8000 caracteres do campo de descrição da Steam explicam o resultado. A Steam não confirma o motivo, mas o
teste confirmou: com a descrição reduzida para 6831 bytes e nada mais mudado no VDF além do changenote e do
timestamp, o publish seguinte da 1.17.0 terminou em `Committing update...Success.`

## As regras

A primeira ideia foi cortar o mínimo (a frase do fenótipo e a linha final de agradecimento), o que deixaria a
descrição em 7987, com 13 caracteres de folga, que a próxima espécie consumiria. A decisão foi trocar o remendo
por regras, fechadas numa entrevista (`/questione-me`):

- **Texto de cada espécie com até 200 caracteres.** Na época, os textos tinham entre 191 e 274, com média de 224.
  Foram reescritos 17, em PT e EN, aprovados em bloco.
- **No máximo 5 espécies por aba.** Só a Humanoids passava, com 8. UN Humans, Star Knight e Mercenaries foram
  para uma nota com emoji, nome e número de retratos. Duas alternativas foram descartadas: a nota só com nomes,
  mais curta, e manter as excedentes como itens sem texto, que continuariam contando como espécies listadas.
- **Validação no `publish-workshop`, antes de subir qualquer coisa.** Uma regra só documentada seria quebrada
  de novo na próxima espécie, e a falha só apareceria depois de subir 500 MB. Validar também no `bun run
  validate` foi descartado para não acoplar o validador geral ao formato da descrição do Workshop.
- **O script confere só o `description.md`.** O `description.pt.md` não é publicado e o publish não o lê; no PT,
  os limites ficam como regra editorial.
- **O limite de 200 vale também para a seção Name Lists**, e o de 5 só para as abas de espécies.

O total é medido em bytes UTF-8 em vez de caracteres porque bytes são sempre maior ou igual: assim o limite fica
seguro sem saber como a Steam conta.

## Junto com a reescrita

- **"Humans (augmented realism)" virou "Humans".** O parêntese vinha da primeira descrição do Workshop (janeiro
  de 2024) e indicava o estilo da arte. Os outros humanos do pacote já levam qualificador (UN, Astral), e a promo
  já usava só "Humans".
- **O `lore` das promos continuou longo.** O `species-promo.json` tinha os 21 textos idênticos aos da
  descrição; encurtá-los obrigaria a regenerar e subir de novo, à mão, as 21 imagens da galeria do Workshop.
