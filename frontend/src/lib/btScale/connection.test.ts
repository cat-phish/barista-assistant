import { expect, it, vi } from 'vitest';
import { openScale } from './connection';
import { fakeScale } from './fakeScale.testing';

const open = (scale: ReturnType<typeof fakeScale>) => openScale(scale.device, { bytes: vi.fn(), drop: vi.fn() }, new AbortController().signal);

it('writes one at a time, and a failed write does not stop the next', async () => {
  const scale = fakeScale();
  const link = await open(scale);
  const answers: { resolve: () => void; reject: (err: Error) => void }[] = [];
  scale.command.writeValueWithResponse.mockImplementation(() => new Promise((resolve, reject) => answers.push({ resolve: () => resolve(undefined), reject })));
  const first = link.write(new Uint8Array([1]));
  const second = link.write(new Uint8Array([2]));
  await vi.waitFor(() => expect(answers).toHaveLength(1));
  answers[0]!.reject(new Error('busy'));
  await expect(first).rejects.toThrow('busy');
  await vi.waitFor(() => expect(answers).toHaveLength(2));
  answers[1]!.resolve();
  await second;
  expect(scale.command.writeValueWithResponse.mock.calls.map(([bytes]) => [...bytes])).toEqual([[1], [2]]);
});

it('writes without a response where that is all the scale offers', async () => {
  const scale = fakeScale();
  scale.command.properties.write = false;
  await (await open(scale)).write(new Uint8Array([1]));
  expect(scale.command.writeValueWithoutResponse).toHaveBeenCalledOnce();
  expect(scale.command.writeValueWithResponse).not.toHaveBeenCalled();
});
