import { z } from 'zod';
import { CAMPOS_EYES, CAMPOS_HAIR, CAMPOS_PERSON, CAMPOS_SPECIES, CAMPOS_TORSO } from './campos';
import { validarSintaxeDeTemplate } from './templates';
import { ANCORAS_VERTICAIS, CHAVES_FIXAS, MODOS_ENQUADRAMENTO, RIGS_VALIDOS } from './vocabulario';
import { CATEGORIAS_VALIDAS, CATEGORIA_DA_CLASSE, SPECIES_CLASSES_VALIDAS, type CategoriaId, type SpeciesClassId } from '../shared/stellaris';

const GENEROS_ALVO = ['male', 'female', 'genderless'] as const;

/** Fonte de verdade do formato de `assets/portraits/ssm_<especie>/portrait.json`
 * — schema `zod`, com tipos TS inferidos automaticamente (`z.infer`, no fim
 * do arquivo). Um schema só, usado pelos dois pipelines que leem o arquivo
 * (`generate-portraits` e `generate-art`).
 *
 * O JSON Schema (`.json`, gerado via `z.toJSONSchema()` nativo do zod v4 —
 * ver `gerar-json-schema.ts`) é um **artefato derivado** deste arquivo, pro
 * `$schema`/autocomplete do VS Code — nunca editado à mão.
 *
 * Convenção de idioma (CLAUDE.md): chaves em inglês (consistente com o resto
 * do repositório), `.describe(...)` em português — é o texto que aparece no
 * IntelliSense do editor ao validar/editar um `portrait.json`.
 *
 * Todo objeto é `.strict()` — chave desconhecida é ERRO, não descartada
 * silenciosamente (comportamento padrão do zod). Isso importa porque um
 * `geracaoArt` escrito contra um formato de campo antigo (renomeado ou
 * removido numa mudança de schema) passaria na validação silenciosamente
 * sem `.strict()`, com o conteúdo antigo todo descartado — com `.strict()`,
 * falha alto e claro, apontando exatamente a chave que não existe mais.
 *
 * **Templates.** O texto de prompt de cada seção mora em `template`, escrito
 * na sintaxe de interpolação (`<secao.campo>`, `[trecho opcional]`) —
 * ver `scripts/generate-art/interpolacao.ts`. Cada `template`/`extra` passa
 * por `validarSintaxeDeTemplate` aqui mesmo, então um colchete sem par ou um
 * `<caminho>` que não existe no schema falha já na leitura do arquivo,
 * inclusive em `bun run portrait`. Sem `template`, a seção cai no template
 * default de `scripts/generate-art/base.json`. */

/** Um `template`/`extra` é validado só na FORMA (sintaxe + caminho existente)
 * — se o campo citado está de fato declarado em alguma variante é validação
 * cruzada, feita no `generate-art`, que é quem conhece os templates default
 * do `base.json`. */
const zTextoDeTemplate = z.string().superRefine((texto, ctx) => {
  const erro = validarSintaxeDeTemplate(texto);
  if (erro) ctx.addIssue({ code: 'custom', message: erro });
});

const zTemplateDaSecao = zTextoDeTemplate
  .optional()
  .describe(
    'Texto desta seção no prompt, na sintaxe de interpolação: "<secao.campo>" injeta o valor do campo (o do objeto já mesclado base→gênero→variante), "[trecho]" marca um trecho opcional, que some inteiro se o campo dentro dele não estiver declarado. Fora de colchetes o campo é OBRIGATÓRIO — não declarar é erro, não um prompt silenciosamente incompleto. Omitido = usa o template default de scripts/generate-art/base.json.'
  );

const zExtraDaSecao = zTextoDeTemplate
  .optional()
  .describe(
    'Texto acrescentado logo depois do template desta seção — mesma sintaxe de interpolação (com ou sem placeholder). Concatena entre base→gênero→variante (não é "o último vence"), pra uma variante acrescentar um detalhe sem reescrever o texto inteiro da base.'
  );

const zSpecies = z
  .object({ ...CAMPOS_SPECIES, template: zTemplateDaSecao, extra: zExtraDaSecao })
  .strict()
  .describe(
    'O que esta ESPÉCIE é — arquétipo visual e o texto que a diferencia das outras que compartilham o mesmo arquétipo. Só pode ser declarada em geracaoArt.base: descreve a espécie inteira, não o indivíduo (o que varia por indivíduo é person/hair/eyes/torso).'
  );

const zPessoa = z
  .object({ ...CAMPOS_PERSON, template: zTemplateDaSecao, extra: zExtraDaSecao })
  .strict()
  .describe('Atributos da pessoa/indivíduo.');

const zCabelo = z
  .object({ ...CAMPOS_HAIR, template: zTemplateDaSecao, extra: zExtraDaSecao })
  .strict()
  .describe('Cabelo.');

const zOlhos = z
  .object({ ...CAMPOS_EYES, template: zTemplateDaSecao, extra: zExtraDaSecao })
  .strict()
  .describe('Olhos.');

const zTorso = z
  .object({ ...CAMPOS_TORSO, template: zTemplateDaSecao, extra: zExtraDaSecao })
  .strict()
  .describe(
    'O que está sobre o tronco do indivíduo — armadura, escama, pele nua, pelagem, roupa comum, o que fizer sentido pra espécie. O template é onde cada cor é posicionada na peça certa ("...top in <torso.primary_color>, ...waistband in <torso.secondary_color>"), em vez de as cores saírem soltas e a IA decidir onde aplicá-las.'
  );

/** Seções que descrevem o INDIVÍDUO — variam entre variantes, então podem ser
 * declaradas em qualquer nível (`base`, gênero, variante) e são mescladas
 * raso, seção a seção. */
const zCamposDoIndividuo = z
  .object({
    person: zPessoa.optional(),
    hair: zCabelo.optional(),
    eyes: zOlhos.optional(),
    torso: zTorso.optional(),
  })
  .strict()
  .describe(
    'Atributos do indivíduo — usados em "base", no bloco de gênero e em cada variante, sempre como overrides parciais mesclados por seção (nunca o objeto inteiro substituído).'
  );

/** Substitui, só para esta espécie, um dos textos fixos e globais de
 * `scripts/generate-art/base.json` (`fixed.style`/`view`/`pose`/`expression`/
 * `negative`, compartilhados por padrão entre todas as espécies). Mesma
 * sintaxe de interpolação de um `template` de seção, e o mesmo comportamento
 * de "nível mais específico vence" (texto INTEIRO substituído, não
 * concatenado como `extra`) — faz sentido pra uma espécie cujo corpo não
 * cabe no `fixed.expression` genérico (ex.: um robô sem boca, onde "lips
 * fully closed" não se aplica). Só existe em `geracaoArt.base`: um traço
 * fixo vale pra espécie inteira, igual `species`. Chave ausente aqui = usa o
 * texto global de `base.json`, igual toda espécie que não declara `fixed`. */
const zFixo = z.object(Object.fromEntries(CHAVES_FIXAS.map((chave) => [chave, zTemplateDaSecao]))).strict();

/** `base` é o único nível que aceita `species`/`fixed`: gênero e variante
 * descrevem indivíduos, e a espécie (e os textos fixos que ela sobrescreve)
 * são os mesmos pros dois. Declarar `species`/`fixed` fora daqui é erro de
 * `.strict()`, com a chave nomeada. */
const zCamposCompostos = zCamposDoIndividuo
  .extend({ species: zSpecies.optional(), fixed: zFixo.optional() })
  .strict()
  .describe(
    'Atributos da espécie (species) mais os do indivíduo, mais overrides de texto fixo (fixed) — forma do bloco "base" e do objeto mesclado que alimenta o prompt.'
  );

const CHAVE_VARIANTE = /^\d{3}$/;

const zQuantidade = z.number().int().positive();

/** `counts` é a **fonte única** dos gêneros da espécie: as chaves presentes
 * dizem se ela tem gênero (`male`+`female`) ou não (`genderless`), e é o mesmo
 * conjunto de chaves que nomeia as subpastas em
 * `assets/portraits/ssm_<name>/<gênero>/` e em `mod/gfx/models/portraits/`.
 * Não existe campo booleano separado declarando isso — seriam duas fontes pro
 * mesmo fato, que precisariam ser validadas uma contra a outra.
 *
 * União estrita (nunca os três juntos, nunca `male` sozinho): o estado
 * inválido não é representável no tipo, então quem consome `counts` não
 * carrega um `| undefined` que a validação já eliminou. Espécie de gênero
 * único não existe hoje e não é suportada — `txt-writer` monta
 * `portrait_groups` assumindo os dois grupos. */
const zCounts = z
  .union(
    [
      z
        .object({
          male: zQuantidade.describe('Quantidade de variantes masculinas.'),
          female: zQuantidade.describe('Quantidade de variantes femininas.'),
        })
        .strict(),
      z
        .object({
          genderless: zQuantidade.describe('Quantidade de variantes (espécie sem gênero).'),
        })
        .strict(),
    ],
    {
      error:
        'counts inválido: espécie sem gênero declara só "genderless"; espécie com gênero declara "male" E "female" (nunca as duas formas juntas, nunca um gênero sozinho). Os valores são inteiros positivos.',
    }
  )
  .describe(
    'Quantidade de variantes por gênero — precisa bater exato com os PNGs encontrados em assets/portraits/ssm_<name>/<gênero>/. As chaves declaradas SÃO os gêneros da espécie: {male, female} para espécie com gênero, {genderless} para espécie sem.'
  );

/** Chave de fenótipo: vira sufixo do ID do portrait no `.txt` gerado
 * (`ssm_<espécie>_<gênero>_<fenótipo>`), então precisa ser identificador
 * Clausewitz seguro. */
const CHAVE_FENOTIPO = /^[a-z][a-z0-9_]*$/;

/** Divide as variantes de cada gênero em fenótipos — no jogo, cada fenótipo
 * vira um portrait próprio (o seletor "Fenótipo" do editor de aparência) e os
 * índices dele viram as `character_textures` desse portrait (o seletor
 * "Cores"). Um mapa só, aplicado igual a todos os gêneros; a ordem das chaves
 * é a ordem do seletor. */
const zFenotipos = z
  .record(
    z.string().regex(CHAVE_FENOTIPO, 'nome de fenótipo inválido: use letras minúsculas, dígitos e "_", começando por letra.'),
    z
      .array(z.string().regex(CHAVE_VARIANTE, 'índice de variante inválido: use 3 dígitos zero-padded ("001").'))
      .min(1)
  )
  .describe(
    'Divide as variantes em fenótipos (seletor "Fenótipo" do editor de aparência do jogo). Chave = nome do fenótipo (vira sufixo do ID do portrait); valor = índices ("001".."NNN") das variantes dele, que viram as cores do fenótipo. Vale igual para todos os gêneros e precisa cobrir todo índice de counts exatamente uma vez. A ordem das chaves é a ordem no jogo. Omitido = um portrait só por gênero.'
  );

/** Config de modelo/sampler/resolução do pipeline de geração de arte via IA
 * (`bun run art`). A família escolhe o modelo (Flux.2 Klein ou Flux.3 Image
 * Klein) e, junto com a variante, o template de workflow; o resto do grafo
 * não tem o que configurar por espécie: cada combinação tem um único arquivo
 * de UNET/CLIP/VAE instalado (ver `docs/pipeline-generate-art.md`), o sampler
 * é fixo em "euler", e a referência visual (`ReferenceLatent` no Flux.2,
 * `ReferenceMultiLatent` no Flux.3) não tem parâmetro de força. O único ajuste
 * é `referenceEnd`: por quanto dos passos ela age. */
export const FAMILIAS_MODELO = ['flux2', 'flux3'] as const;
const VARIANTES_MODELO = ['distilled', 'base'] as const;

/** Variantes que cada família tem instaladas e com template. O Flux.3 só tem a
 * distilled: a base não foi baixada nem testada. */
const VARIANTES_DA_FAMILIA: Record<FamiliaModelo, readonly VarianteModelo[]> = {
  flux2: ['distilled', 'base'],
  flux3: ['distilled'],
};

const zModelo = z
  .object({
    familia: z
      .enum(FAMILIAS_MODELO)
      .describe(
        'Família do modelo: "flux2" (Flux.2 Klein 4B — distilled ou base) ou "flux3" (Flux.3 Image Klein, só distilled). Obrigatório: escolhe o template de workflow junto com variant.'
      ),
    variant: z
      .enum(VARIANTES_MODELO)
      .optional()
      .describe(
        '"distilled" (poucos passos, CFG=1, o negativo é descartado via ConditioningZeroOut — padrão) ou "base" (só flux2: 20 passos, CFG=5, negativo real; ~5x mais lento, para o lote final quando a qualidade extra compensar). Ausente = "distilled".'
      ),
    steps: z
      .number()
      .int()
      .positive()
      .optional()
      .describe('Passos do sampler. Ausente mantém o padrão da família/variante (flux2 distilled=4, flux2 base=20, flux3 distilled=16).'),
    cfg: z
      .number()
      .positive()
      .optional()
      .describe(
        'CFG scale. Ausente mantém o padrão da família/variante (flux2 distilled=1, flux2 base=5, flux3 distilled=1 — CFG≠1 numa distilled tende a degradar a qualidade, já que a guidance foi destilada nos pesos).'
      ),
    aspectRatio: z
      .string()
      .regex(/^\d+:\d+$/, 'formato esperado "W:H" (ex.: "2:3", "4:5")')
      .optional()
      .describe(
        'Proporção largura:altura livre (ex.: "2:3", "4:5", "1:1") — width/height são derivados preservando a contagem de megapixels do quadrado 1024x1024, arredondados pro múltiplo de 16 mais próximo. Ausente = "1:1".'
      ),
    referenceEnd: z
      .number()
      .gt(0)
      .lte(1)
      .optional()
      .describe(
        'Fração inicial dos passos em que as imagens de referência agem (0 < x ≤ 1); no resto, o prompt segue só com o texto. Com a referência até o fim, o modelo tende a copiá-la (rosto, roupa, acabamento); cortando antes, ela passa composição, pose e paleta e o texto define o indivíduo. Ex.: 0.5 = metade dos passos. Ausente = 1 (referência em todos os passos). Sem efeito sem referenceImage.'
      ),
  })
  .strict()
  .superRefine((modelo, ctx) => {
    const variant = modelo.variant ?? 'distilled';
    if (!VARIANTES_DA_FAMILIA[modelo.familia].includes(variant)) {
      ctx.addIssue({
        code: 'custom',
        path: ['variant'],
        message: `a família "${modelo.familia}" não tem a variante "${variant}" — variantes disponíveis: ${VARIANTES_DA_FAMILIA[modelo.familia].join(', ')}.`,
      });
    }
  })
  .describe('Modelo (família + variante), sampler e resolução da geração de arte — ver geracaoArt.');

/** Variante individual dentro de `variantes` — os campos do indivíduo
 * (person/hair/eyes/torso), mais `seed`: a seed de geração desta variante
 * específica. Não participa do merge de `mesclarCampos` (não é um campo de
 * prompt, é um parâmetro de geração) — é lido direto de
 * `bloco.variantes[chave].seed` em `generate-art/index.ts`, com precedência
 * `--seed` da CLI → este campo → hash determinístico (`seedDeterministica`,
 * ver `generate-art/seed.ts`).
 *
 * Descreve a seed da imagem que está em disco, e é o `bun run art` quem o
 * mantém assim: toda forma de `--seed` grava o resultado aqui depois de
 * gerar o PNG — `--seed N` fixa `N`, `--seed` sem valor sorteia (o reroll da
 * variante), e `--seed default` apaga a chave, devolvendo a variante ao hash
 * determinístico. Colar um número à mão continua valendo; ausente, a variante
 * cai no hash determinístico. */
const zVariante = zCamposDoIndividuo
  .extend({
    seed: z
      .number()
      .int()
      .nonnegative()
      .optional()
      .describe(
        'Seed de geração desta variante (noise_seed do ComfyUI) — a seed da imagem em disco, gravada automaticamente por qualquer forma de "bun run art --seed" (um inteiro fixa aquele valor; sem valor sorteia um) ou colada à mão. Fixa a imagem: reexecuções sem --seed reproduzem esta seed. Ausente = usa a seed determinística; "--seed default" apaga esta chave e devolve a variante a ela.'
      ),
    referenceImage: z
      .string()
      .optional()
      .describe(
        'Override da referência visual só desta variante — substitui INTEIRA (não concatena) a lista de geracaoArt.<gênero>.referenceImage para esta chave, quando a referência do gênero puxa o resultado pra um lado que essa variante especificamente não deve seguir (ex.: um formato de olho/visor que a referência do gênero fixa e o texto sozinho não consegue vencer). Uma imagem só, ao contrário da lista do gênero — se precisar de mais de uma, o override não serve, revise a referência do gênero em vez disso. Ausente = usa a lista do gênero normalmente.'
      ),
  })
  .strict();

function zBlocoGenero() {
  return zCamposDoIndividuo
    .extend({
      referenceImage: z
        .array(z.string())
        .optional()
        .describe(
          'Imagens de referência (conceito visual, ex.: gerado no Midjourney) deste gênero — cada entrada é um indivíduo/conceito diferente da espécie (não ângulos do mesmo personagem), todas anexadas à conditioning (ReferenceLatent encadeado no flux2, um ReferenceMultiLatent no flux3) pra dar amplitude visual ao resultado. Lista só existe neste nível (gênero); uma variante pode sobrescrevê-la inteira com uma imagem só via variantes.<chave>.referenceImage. Ausente/vazio = txt2img puro, sem referência.'
        ),
      variantes: z
        .record(z.string().regex(CHAVE_VARIANTE), zVariante)
        .describe(
          'Uma variante nomeada por indivíduo — chave é o índice zero-padded a 3 dígitos ("001".."NNN"), mesma convenção do PNG final. A contagem de chaves precisa bater exatamente com counts.<gênero>.'
        ),
    })
    .strict()
    .describe('Bloco de um gênero (male/female/genderless): overrides sobre base, mais uma variante nomeada por indivíduo.');
}

const zGeracaoArt = z
  .object({
    base: zCamposCompostos,
    modelo: zModelo,
    male: zBlocoGenero().optional(),
    female: zBlocoGenero().optional(),
    genderless: zBlocoGenero().optional(),
  })
  .strict()
  .describe(
    'Configuração completa de geração de arte via IA (bun run art, Flux.2 ou Flux.3 Klein) pra esta espécie. Espécie sem geracaoArt declara "legado": true.'
  );

const zPortraitConfigBase = z
  .object({
    name: z.string().describe('Nome da espécie sem o prefixo ssm_ — precisa bater com o nome da pasta assets/portraits/ssm_<name>/.'),
    rig: z.enum(RIGS_VALIDOS).optional().describe('Rig de retrato compartilhado. Omitido = sl_shared.'),
    modo: z.enum(MODOS_ENQUADRAMENTO).optional().describe('Modo de enquadramento — só faz sentido em rig com guia (ssm_shared). Omitido = largura.'),
    ancora: z.enum(ANCORAS_VERTICAIS).optional().describe('O que encosta no topo do guia — só faz sentido em rig com guia (ssm_shared). Omitido = conteudo.'),
    species_classes: z
      .array(z.enum(SPECIES_CLASSES_VALIDAS))
      .min(1)
      .describe(
        'species_class do Stellaris que esta espécie pode ter, em ORDEM DE PREFERÊNCIA. A primeira recebe o gate positivo do DLC dela; as seguintes acumulam as negações, então quem não tem o DLC cai na próxima da lista (ex.: ["AQUATIC","HUM"] = aquática pra quem tem o Aquatics Species Pack, humanoide pros demais). Uma classe só = espécie sem fallback.'
      ),
    categories: z
      .array(z.enum(CATEGORIAS_VALIDAS))
      .describe(
        'Categorias (abas do editor de império) onde esta espécie aparece, declaradas por extenso — inclusive as que espelham uma classe declarada em species_classes. "sagittarius" nunca é declarada: toda espécie do mod entra nela automaticamente.'
      ),
    counts: zCounts,
    fenotipos: zFenotipos.optional(),
    legado: z
      .literal(true)
      .optional()
      .describe(
        'Marca que a arte desta espécie não passou pelo pipeline de geração (bun run art). Obrigatório quando não há geracaoArt, proibido quando há.'
      ),
    geracaoArt: zGeracaoArt.optional(),
  })
  .strict()
  .describe('Formato completo de assets/portraits/ssm_<especie>/portrait.json.');

/** Confere que, pra todo gênero em que `geracaoArt.<gênero>` está presente, a
 * contagem de `variantes` bate exatamente com `counts.<gênero>` e as chaves
 * são sequenciais "001".."NNN", zero-padded, sem buraco — validação cruzada
 * entre `counts` (nível raiz) e `geracaoArt` (aninhado), impossível de
 * expressar só com `z.record`/enum isolado. */
function validarVariantesDeGeracaoArt(
  ctx: z.RefinementCtx,
  geracaoArt: GeracaoArt | undefined,
  counts: Counts
): void {
  if (!geracaoArt) return;

  for (const genero of GENEROS_ALVO) {
    const bloco = geracaoArt[genero];
    if (!bloco) continue;

    const esperado = quantidadeDe(counts, genero);
    if (esperado === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['counts', genero],
        message: `geracaoArt.${genero} está declarado, mas counts.${genero} não — a contagem de variantes precisa vir de algum lugar.`,
      });
      continue;
    }

    const chaves = Object.keys(bloco.variantes).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    if (chaves.length !== esperado) {
      ctx.addIssue({
        code: 'custom',
        path: ['geracaoArt', genero, 'variantes'],
        message: `contagem declarada em counts.${genero} (${esperado}) não bate com o número de variantes em geracaoArt.${genero}.variantes (${chaves.length}).`,
      });
      continue;
    }

    chaves.forEach((chave, index) => {
      const esperada = String(index + 1).padStart(3, '0');
      if (chave !== esperada) {
        ctx.addIssue({
          code: 'custom',
          path: ['geracaoArt', genero, 'variantes', chave],
          message: `esperava a variante "${esperada}" na posição ${index}, encontrou "${chave}" — chaves precisam ser sequenciais e zero-padded a 3 dígitos, sem buracos.`,
        });
      }
    });
  }
}

function duplicatas(valores: readonly string[]): string[] {
  const contagem = new Map<string, number>();
  for (const valor of valores) contagem.set(valor, (contagem.get(valor) ?? 0) + 1);
  return [...contagem].filter(([, vezes]) => vezes > 1).map(([valor]) => valor);
}

/** Confere a filiação declarada: nenhuma repetição (a ordem de `species_classes`
 * é significativa, então uma classe repetida geraria dois gates para a mesma
 * espécie), e nenhuma categoria **espelhada** sem a classe que ela espelha —
 * declarar `aquatics` sem `AQUATIC` prometeria a espécie numa aba onde ela
 * nunca poderia existir.
 *
 * O inverso **não** é exigido: uma espécie pode ter uma classe sem declarar a
 * categoria espelhada dela, e assim aparecer só nas abas temáticas (mais a
 * guarda-chuva `sagittarius`). */
function validarFiliacao(
  ctx: z.RefinementCtx,
  speciesClasses: SpeciesClassId[],
  categories: CategoriaId[]
): void {
  for (const repetida of duplicatas(speciesClasses)) {
    ctx.addIssue({
      code: 'custom',
      path: ['species_classes'],
      message: `species_class "${repetida}" declarada mais de uma vez — a lista é uma ordem de preferência, sem repetição.`,
    });
  }

  for (const repetida of duplicatas(categories)) {
    ctx.addIssue({
      code: 'custom',
      path: ['categories'],
      message: `categoria "${repetida}" declarada mais de uma vez.`,
    });
  }

  const classesDeclaradas = new Set<SpeciesClassId>(speciesClasses);
  for (const categoria of categories) {
    const classeEspelhada = (Object.keys(CATEGORIA_DA_CLASSE) as SpeciesClassId[]).find(
      (classe) => CATEGORIA_DA_CLASSE[classe] === categoria
    );
    if (classeEspelhada !== undefined && !classesDeclaradas.has(classeEspelhada)) {
      ctx.addIssue({
        code: 'custom',
        path: ['categories'],
        message: `categoria "${categoria}" espelha a species_class "${classeEspelhada}", que não está em species_classes.`,
      });
    }
  }
}

/** Toda espécie declara a origem da arte: ou `geracaoArt` (passou pelo
 * pipeline de geração) ou `legado: true` (não passou). Nenhum dos dois deixa a
 * origem implícita; os dois juntos se contradizem. */
function validarOrigemDaArte(ctx: z.RefinementCtx, config: z.infer<typeof zPortraitConfigBase>): void {
  if (!config.geracaoArt && !config.legado) {
    ctx.addIssue({
      code: 'custom',
      path: ['legado'],
      message: 'portrait legado: declare geracaoArt ou marque "legado": true (arte que não passou pelo bun run art).',
    });
  }
  if (config.geracaoArt && config.legado) {
    ctx.addIssue({
      code: 'custom',
      path: ['legado'],
      message: '"legado": true contradiz geracaoArt — uma espécie com geracaoArt passou pelo pipeline de geração.',
    });
  }
}

/** O mapa de fenótipos vale igual para todos os gêneros, então todos precisam
 * ter a mesma quantidade de variantes; e a divisão precisa ser uma partição de
 * `001..N` — cada índice em exatamente um fenótipo. */
function validarFenotipos(ctx: z.RefinementCtx, fenotipos: Fenotipos | undefined, counts: Counts): void {
  if (!fenotipos) return;

  const quantidades = generosDe(counts).map((genero) => quantidadeDe(counts, genero)!);
  if (new Set(quantidades).size > 1) {
    ctx.addIssue({
      code: 'custom',
      path: ['fenotipos'],
      message: `fenotipos vale para todos os gêneros, mas counts declara quantidades diferentes (${quantidades.join(' × ')}).`,
    });
    return;
  }

  const total = quantidades[0]!;
  const declarados = Object.values(fenotipos).flat();

  for (const repetido of duplicatas(declarados)) {
    ctx.addIssue({
      code: 'custom',
      path: ['fenotipos'],
      message: `índice "${repetido}" aparece mais de uma vez em fenotipos — cada variante pertence a um fenótipo só.`,
    });
  }

  for (const [nome, indices] of Object.entries(fenotipos)) {
    for (const indice of indices) {
      if (Number(indice) < 1 || Number(indice) > total) {
        ctx.addIssue({
          code: 'custom',
          path: ['fenotipos', nome],
          message: `índice "${indice}" fora da faixa: counts declara ${total} variantes ("001".."${String(total).padStart(3, '0')}").`,
        });
      }
    }
  }

  const presentes = new Set(declarados);
  const ausentes = Array.from({ length: total }, (_, i) => String(i + 1).padStart(3, '0')).filter(
    (indice) => !presentes.has(indice)
  );
  if (ausentes.length > 0) {
    ctx.addIssue({
      code: 'custom',
      path: ['fenotipos'],
      message: `variantes fora de qualquer fenótipo: ${ausentes.join(', ')} — fenotipos precisa cobrir todo índice de counts.`,
    });
  }
}

export const zPortraitConfig = zPortraitConfigBase.superRefine((config, ctx) => {
  validarOrigemDaArte(ctx, config);
  validarVariantesDeGeracaoArt(ctx, config.geracaoArt, config.counts);
  validarFenotipos(ctx, config.fenotipos, config.counts);
  validarFiliacao(ctx, config.species_classes, config.categories);
});

export type Counts = z.infer<typeof zCounts>;
export type Fenotipos = z.infer<typeof zFenotipos>;

/** Os gêneros que a espécie tem, na ordem canônica de `GENEROS_ALVO` — as
 * chaves de `counts`, que também são os nomes das subpastas em `assets/` e em
 * `mod/`. Ponto único que traduz "o que o arquivo declara" em "quais gêneros
 * percorrer", usado por todo pipeline que itera gênero. */
export function generosDe(counts: Counts): GeneroAlvo[] {
  return GENEROS_ALVO.filter((genero) => genero in counts);
}

/** A quantidade declarada para um gênero, ou `undefined` se a espécie não o
 * tem. Só faz sentido quando o gênero vem de fora do arquivo (argumento de
 * linha de comando, por exemplo) — quem itera `generosDe` já sabe que existe. */
export function quantidadeDe(counts: Counts, genero: GeneroAlvo): number | undefined {
  return (counts as Partial<Record<GeneroAlvo, number>>)[genero];
}

export type PortraitConfig = z.infer<typeof zPortraitConfig>;
export type CamposCompostos = z.infer<typeof zCamposCompostos>;
export type Variante = z.infer<typeof zVariante>;
export type GeracaoArt = z.infer<typeof zGeracaoArt>;
export type GeracaoArtGenero = z.infer<ReturnType<typeof zBlocoGenero>>;
export type GeracaoArtModelo = z.infer<typeof zModelo>;
export type FamiliaModelo = (typeof FAMILIAS_MODELO)[number];
export type VarianteModelo = (typeof VARIANTES_MODELO)[number];
export type GeneroAlvo = (typeof GENEROS_ALVO)[number];
