import type { FamiliaModelo, GeracaoArtModelo } from '../portrait-schema';
import { ASPECT_RATIO_PADRAO, resolverAspectRatio, type Resolucao } from './resolution';

/** IDs dos nodes fixos que os três templates de `scripts/comfyui/`
 * (`ssm_species_portrait_workflow.json`, `..._distilled.json`,
 * `..._flux3.json`) compartilham — hardcoded porque os templates são arquivos
 * fixos deste pipeline. Se um workflow for editado e reexportado, estes IDs
 * precisam ser conferidos junto.
 *
 * Só cobre os nodes que sempre existem (baseline sem referência). Os nodes de
 * referência são criados dinamicamente abaixo, com IDs novos — o número de
 * referências varia por gênero/espécie, então não cabe num template fixo. */
const NODE_IDS = {
  vae: '3',
  positivo: '4',
  negativo: '5',
  latente: '6',
  saveImage: '17',
} as const;

/** Nodes de sampler do grafo do Flux.2: ruído, scheduler (que também recebe
 * width/height) e guider separados, ligados num `SamplerCustomAdvanced`. */
const NODE_IDS_FLUX2 = {
  ruido: '7',
  scheduler: '9',
  guider: '10',
} as const;

/** O grafo do Flux.3 concentra seed/steps/cfg/conditioning num `KSampler`. */
const NODE_IDS_FLUX3 = {
  sampler: '7',
} as const;

/** Um "prompt" no sentido da API do ComfyUI: o grafo de nodes inteiro,
 * `{ [nodeId]: { class_type, inputs, ... } }` — não confundir com o texto do
 * prompt de geração. */
export type PromptComfyUI = Record<string, { class_type: string; inputs: Record<string, unknown>; [k: string]: unknown }>;

type Ligacao = [string, number];

export interface OpcoesMontagem {
  seed: number;
  filenamePrefix: string;
  modelo: GeracaoArtModelo;
  /** Nomes dos arquivos já enviados ao `input/` do ComfyUI (via
   * `enviarImagemDeReferencia`), na mesma ordem declarada em
   * `referenceImage` — undefined/vazio = sem referência nenhuma, o sampler
   * liga direto nos dois nodes de conditioning (é assim que os templates já
   * vêm). */
  imagensReferenciaEnviadas?: string[];
}

/** Escala fixa da referência antes de codificar em latente — `1` megapixel,
 * o mesmo padrão que ancora `resolverAspectRatio` (ver `resolution.ts`).
 * Independente da resolução de geração: a referência só acrescenta tokens à
 * conditioning (ver `KV_Attn_Input` no código-fonte do `ReferenceLatent`),
 * não precisa bater pixel a pixel com o latente principal. */
const MEGAPIXELS_REFERENCIA = 1;

/** Fração inicial dos passos em que o positivo do Flux.3 leva as referências
 * (ver `ligarReferenciasFlux3`). 0,35 venceu o teste com 1 MP em todos os
 * passos, 0,25 MP em todos os passos e sem referência; registro em
 * `docs/history/2026-12-02-flux3-referencia-parcial.md`. */
const FRACAO_DOS_PASSOS_COM_REFERENCIA_FLUX3 = 0.35;

/** IDs dos nodes dinâmicos começam aqui, bem acima dos IDs fixos dos
 * templates (1–17) — evita colisão sem consultar o template. */
const PRIMEIRO_ID_DINAMICO = 100;

/** O que muda entre famílias: onde seed/steps/cfg/resolução entram e como as
 * referências viram conditioning. */
interface GrafoDaFamilia {
  aplicarSampler(workflow: PromptComfyUI, modelo: GeracaoArtModelo, seed: number, resolucao: Resolucao): void;
  ligarReferencias(workflow: PromptComfyUI, imagens: string[]): void;
}

const GRAFOS: Record<FamiliaModelo, GrafoDaFamilia> = {
  flux2: { aplicarSampler: aplicarSamplerFlux2, ligarReferencias: ligarReferenciasFlux2 },
  flux3: { aplicarSampler: aplicarSamplerFlux3, ligarReferencias: ligarReferenciasFlux3 },
};

/** Clona o template da família/variante (a escolha do arquivo é de quem
 * chama, ver `index.ts`) e injeta o texto já pronto (`prompts.positive`/
 * `.negative`, montado por `prompt-builder.ts#montarPrompts`), a seed, o
 * prefixo de arquivo, `steps`/`cfg`/resolução de `geracaoArt.modelo`
 * (`aspectRatio` ausente cai no padrão `1:1`) e os nodes de referência
 * (quando `imagensReferenciaEnviadas` não está vazio).
 *
 * O texto negativo só é escrito quando o template tem um `CLIPTextEncode` de
 * verdade no node negativo — as distilled usam `ConditioningZeroOut` ali (sem
 * input de texto), então `prompts.negative` é ignorado nesse caso (CFG=1 zera
 * a guidance negativa de qualquer forma). */
export function montarPrompt(
  template: PromptComfyUI,
  prompts: { positive: string; negative: string },
  opcoes: OpcoesMontagem
): PromptComfyUI {
  const workflow = structuredClone(template);
  const grafo = GRAFOS[opcoes.modelo.familia];

  workflow[NODE_IDS.positivo]!.inputs.text = prompts.positive;
  // Checa o class_type real do template em vez de confiar em
  // modelo.variant: resiste a um template trocado sem atualizar o campo.
  if (workflow[NODE_IDS.negativo]!.class_type === 'CLIPTextEncode') {
    workflow[NODE_IDS.negativo]!.inputs.text = prompts.negative;
  }
  workflow[NODE_IDS.saveImage]!.inputs.filename_prefix = opcoes.filenamePrefix;

  const resolucao = resolverAspectRatio(opcoes.modelo.aspectRatio ?? ASPECT_RATIO_PADRAO);
  workflow[NODE_IDS.latente]!.inputs.width = resolucao.width;
  workflow[NODE_IDS.latente]!.inputs.height = resolucao.height;
  grafo.aplicarSampler(workflow, opcoes.modelo, opcoes.seed, resolucao);

  const imagens = opcoes.imagensReferenciaEnviadas ?? [];
  if (imagens.length > 0) grafo.ligarReferencias(workflow, imagens);

  return workflow;
}

function aplicarSamplerFlux2(workflow: PromptComfyUI, modelo: GeracaoArtModelo, seed: number, resolucao: Resolucao): void {
  workflow[NODE_IDS_FLUX2.ruido]!.inputs.noise_seed = seed;
  const scheduler = workflow[NODE_IDS_FLUX2.scheduler]!.inputs;
  scheduler.width = resolucao.width;
  scheduler.height = resolucao.height;
  if (modelo.steps !== undefined) scheduler.steps = modelo.steps;
  if (modelo.cfg !== undefined) workflow[NODE_IDS_FLUX2.guider]!.inputs.cfg = modelo.cfg;
}

function aplicarSamplerFlux3(workflow: PromptComfyUI, modelo: GeracaoArtModelo, seed: number): void {
  const sampler = workflow[NODE_IDS_FLUX3.sampler]!.inputs;
  sampler.seed = seed;
  if (modelo.steps !== undefined) sampler.steps = modelo.steps;
  if (modelo.cfg !== undefined) sampler.cfg = modelo.cfg;
}

function geradorDeIds(): () => string {
  let proximoId = PRIMEIRO_ID_DINAMICO;
  return () => String(proximoId++);
}

/** Flux.2: cada referência é um indivíduo/conceito diferente da espécie, não
 * um ângulo do mesmo personagem — cada `ReferenceLatent` acrescenta seu
 * latente à lista "reference_latents" da conditioning recebida da anterior,
 * no positivo e no negativo (padrão do template oficial "Image Edit" do
 * Flux.2 Klein — ver `docs/pipeline-generate-art.md`). */
function ligarReferenciasFlux2(workflow: PromptComfyUI, imagens: string[]): void {
  const novoId = geradorDeIds();
  let conditioningPositivo: Ligacao = [NODE_IDS.positivo, 0];
  let conditioningNegativo: Ligacao = [NODE_IDS.negativo, 0];

  for (const nomeArquivo of imagens) {
    const idLoad = novoId();
    const idScale = novoId();
    const idEncode = novoId();
    const idRefPositivo = novoId();
    const idRefNegativo = novoId();

    workflow[idLoad] = { class_type: 'LoadImage', inputs: { image: nomeArquivo } };
    workflow[idScale] = {
      class_type: 'ImageScaleToTotalPixels',
      inputs: {
        image: [idLoad, 0],
        upscale_method: 'nearest-exact',
        megapixels: MEGAPIXELS_REFERENCIA,
        // Exigido pela API mesmo tendo default no node — sem isso o ComfyUI
        // recusa o grafo com "required_input_missing".
        resolution_steps: 1,
      },
    };
    workflow[idEncode] = {
      class_type: 'VAEEncode',
      inputs: { pixels: [idScale, 0], vae: [NODE_IDS.vae, 0] },
    };
    // O mesmo latente da referência alimenta os dois ramos — só a
    // conditioning de entrada difere entre eles.
    workflow[idRefPositivo] = {
      class_type: 'ReferenceLatent',
      inputs: { conditioning: conditioningPositivo, latent: [idEncode, 0] },
    };
    workflow[idRefNegativo] = {
      class_type: 'ReferenceLatent',
      inputs: { conditioning: conditioningNegativo, latent: [idEncode, 0] },
    };

    conditioningPositivo = [idRefPositivo, 0];
    conditioningNegativo = [idRefNegativo, 0];
  }

  workflow[NODE_IDS_FLUX2.guider]!.inputs.positive = conditioningPositivo;
  workflow[NODE_IDS_FLUX2.guider]!.inputs.negative = conditioningNegativo;
}

/** Flux.3: um único `ReferenceMultiLatent` recebe todas as referências
 * (`images.image0..N`, na ordem declarada), redimensiona cada uma para
 * `MEGAPIXELS_REFERENCIA` e anexa os latentes ao positivo e ao negativo de
 * uma vez (padrão do template oficial "FLUX 3 Image Klein: editing"). As
 * chaves `pai.filho` são como a API do ComfyUI serializa as entradas
 * `DynamicCombo` (`resolution`) e `Autogrow` (`images`). A saída
 * `empty_latent` não é usada: o latente vem do `aspectRatio` da espécie.
 *
 * O positivo com referência vale só nos primeiros
 * `FRACAO_DOS_PASSOS_COM_REFERENCIA_FLUX3` do sampling; no resto, o positivo
 * só com texto (`ConditioningSetTimestepRange` + `ConditioningCombine`). O
 * Flux.3 Klein é um modelo de edição e trata a referência como a imagem a
 * editar: valendo até o fim, ela fixa rosto, roupa e detalhes, e o texto não
 * consegue variar o indivíduo. No começo do sampling ela ainda passa
 * composição, paleta e estilo. O negativo segue com referência em todos os
 * passos, sem efeito no CFG 1 da distilled. */
function ligarReferenciasFlux3(workflow: PromptComfyUI, imagens: string[]): void {
  const novoId = geradorDeIds();
  const entradasDeImagem: Record<string, Ligacao> = {};

  imagens.forEach((nomeArquivo, indice) => {
    const idLoad = novoId();
    workflow[idLoad] = { class_type: 'LoadImage', inputs: { image: nomeArquivo } };
    entradasDeImagem[`images.image${indice}`] = [idLoad, 0];
  });

  const idReferencias = novoId();
  workflow[idReferencias] = {
    class_type: 'ReferenceMultiLatent',
    inputs: {
      positive: [NODE_IDS.positivo, 0],
      negative: [NODE_IDS.negativo, 0],
      vae: [NODE_IDS.vae, 0],
      resolution: 'resize',
      'resolution.megapixels': MEGAPIXELS_REFERENCIA,
      ...entradasDeImagem,
    },
  };

  const idInicio = novoId();
  workflow[idInicio] = {
    class_type: 'ConditioningSetTimestepRange',
    inputs: { conditioning: [idReferencias, 0], start: 0, end: FRACAO_DOS_PASSOS_COM_REFERENCIA_FLUX3 },
  };
  const idResto = novoId();
  workflow[idResto] = {
    class_type: 'ConditioningSetTimestepRange',
    inputs: { conditioning: [NODE_IDS.positivo, 0], start: FRACAO_DOS_PASSOS_COM_REFERENCIA_FLUX3, end: 1 },
  };
  const idPositivo = novoId();
  workflow[idPositivo] = {
    class_type: 'ConditioningCombine',
    inputs: { conditioning_1: [idInicio, 0], conditioning_2: [idResto, 0] },
  };

  workflow[NODE_IDS_FLUX3.sampler]!.inputs.positive = [idPositivo, 0];
  workflow[NODE_IDS_FLUX3.sampler]!.inputs.negative = [idReferencias, 1];
}
