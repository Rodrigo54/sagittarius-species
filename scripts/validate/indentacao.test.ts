import { describe, expect, test } from 'bun:test';
import { verificarIndentacao } from './indentacao';

describe('verificarIndentacao', () => {
  test('aceita indentação em múltiplos de 2 espaços e linhas vazias', () => {
    expect(verificarIndentacao('a = {\n  b = {\n    c = yes\n  }\n\n}\n', 'x.txt')).toEqual([]);
  });

  test('acusa tab na indentação e no meio da linha, com arquivo e linha', () => {
    expect(verificarIndentacao('a = {\n\tb = yes\n  "c"\t= yes\n}', 'x.txt')).toEqual([
      'x.txt:2: usa tab (o .editorconfig pede 2 espaços).',
      'x.txt:3: usa tab (o .editorconfig pede 2 espaços).',
    ]);
  });

  test('acusa indentação com número ímpar de espaços', () => {
    expect(verificarIndentacao('a = {\n   b = yes\n}', 'x.txt')).toEqual([
      'x.txt:2: indentação fora de múltiplos de 2 espaços.',
    ]);
  });
});
