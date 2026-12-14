import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitStreams, resolveStreamSelection } from './streamLayout.ts';

test('duas telas ficam lado a lado no desktop e empilhadas no celular', () => {
  assert.equal(fitStreams(2, 1200, 650).columns, 2);
  assert.equal(fitStreams(2, 360, 640).columns, 1);
});

test('a grade cabe no espaço disponível e mantém a proporção sem cortes', () => {
  for (const count of [1, 2, 3, 4, 5, 6, 9, 12]) {
    for (const [width, height] of [[360, 560], [1000, 480], [1920, 1080], [2560, 720]]) {
      const layout = fitStreams(count, width, height);
      assert.ok(layout.width * layout.columns + 10 * (layout.columns - 1) <= width + 0.01);
      assert.ok(layout.height * layout.rows + 10 * (layout.rows - 1) <= height + 0.01);
      assert.ok(Math.abs(layout.width / layout.height - 16 / 9) < 0.001);
      assert.ok(layout.columns * layout.rows >= count);
    }
  }
});

test('telas encerradas saem da seleção e a visualização nunca fica vazia por isso', () => {
  assert.deepEqual(resolveStreamSelection(['b', 'c'], ['a', 'b']), ['b']);
  assert.deepEqual(resolveStreamSelection(['b', 'c'], ['a']), ['b']);
  assert.deepEqual(resolveStreamSelection([], ['a']), []);
  assert.deepEqual(resolveStreamSelection(['a', 'b'], null), ['a', 'b']);
});
