import { describe, expect, test } from 'bun:test';
import { gerarConteudoTxt, localizarFechamentoGameSetup, normalizarEspacos } from './txt-writer';

const SELETOR = `room_selector = {
	# Script may point to textures ending with "_room.dds" { entre chaves no comentário }
	default = "default_room"

	game_setup = {
		"default_room"			= { always = yes }
		"lithoid_room" 	= { owner = { is_ai = no } }
	}

	ruler = {
		"crisis_room" = {
 			exists = owner
		}
	}
}
`;

const DOIS_ROOMS = { arquivos: ['001_room.png', '002_room.png'] };

describe('gerarConteudoTxt', () => {
  test('insere as entradas do mod no fim do game_setup, antes do ruler, com 2 espaços por nível', () => {
    expect(gerarConteudoTxt(DOIS_ROOMS, SELETOR)).toBe(`room_selector = {
  # Script may point to textures ending with "_room.dds" { entre chaves no comentário }
  default = "default_room"

  game_setup = {
    "default_room" = { always = yes }
    "lithoid_room" = { owner = { is_ai = no } }
    # Sagittarius Species
    "001_room" = { always = yes }
    "002_room" = { always = yes }
  }

  ruler = {
    "crisis_room" = {
      exists = owner
    }
  }
}
`);
  });

  test('abre uma linha para as entradas quando a chave de fechamento divide a linha com a última entrada', () => {
    const gerado = gerarConteudoTxt(DOIS_ROOMS, 'room_selector = { game_setup = { "a_room" = { always = yes } } }');
    expect(gerado).toBe('room_selector = { game_setup = { "a_room" = { always = yes } '
      + '\n    # Sagittarius Species\n    "001_room" = { always = yes }\n    "002_room" = { always = yes }\n} }');
  });
});

describe('normalizarEspacos', () => {
  test('não usa tab em nenhuma linha', () => {
    expect(normalizarEspacos(SELETOR)).not.toContain('\t');
  });

  test('preserva espaços dentro de aspas e o texto dos comentários', () => {
    expect(normalizarEspacos('a = {\n\t"dois  espaços"\t= b # comentário  com  espaços\n}'))
      .toBe('a = {\n  "dois  espaços" = b # comentário  com  espaços\n}');
  });
});

describe('localizarFechamentoGameSetup', () => {
  test('ignora game_setup aninhado fora do primeiro nível do room_selector', () => {
    const seletor = 'room_selector = { ruler = { game_setup = { } } }';
    expect(() => localizarFechamentoGameSetup(seletor)).toThrow('sem bloco game_setup');
  });

  test('falha quando o game_setup não existe', () => {
    expect(() => localizarFechamentoGameSetup('room_selector = { ruler = { } }')).toThrow('sem bloco game_setup');
  });

  test('falha quando o game_setup não fecha', () => {
    expect(() => localizarFechamentoGameSetup('room_selector = { game_setup = { "a" = { always = yes }'))
      .toThrow('chaves desbalanceadas');
  });

  test('falha com chave de fechamento sobrando antes do game_setup', () => {
    expect(() => localizarFechamentoGameSetup('} room_selector = { game_setup = { } }')).toThrow('chaves desbalanceadas');
  });
});
